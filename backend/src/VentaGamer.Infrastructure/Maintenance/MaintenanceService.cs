using System.Security.Cryptography;
using System.Text;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using VentaGamer.Application.Maintenance;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Maintenance;

public class MaintenanceService : IMaintenanceService
{
    // Fallbacks: la carpeta dentro del contenedor SQL Server (mapeada al volumen sqldata)
    // y el nombre de la BD de desarrollo. A2: ambos son configurables.
    private const string DefaultBackupDir = "/var/opt/mssql/data/backups";
    private const string DefaultDatabaseName = "VentaGamer";

    private readonly AppDbContext _db;
    private readonly string _backupDir;
    private readonly string _databaseName;
    private readonly byte[] _hmacKey;

    public MaintenanceService(AppDbContext db, IConfiguration config)
    {
        _db = db;
        _backupDir = NullIfBlank(config["Maintenance:BackupDirectory"]) ?? DefaultBackupDir;

        // A2: el nombre estaba hardcodeado en el BACKUP DATABASE y en los filtros de msdb.
        // Prioridad: configuracion explicita -> catalogo del connection string -> fallback historico.
        _databaseName = NullIfBlank(config["Maintenance:DatabaseName"])
                        ?? NullIfBlank(TryGetCatalogFromConnection())
                        ?? DefaultDatabaseName;

        _hmacKey = RowIntegrity.ResolveKey(config);
    }

    public async Task<BackupResult> CreateBackupAsync(CancellationToken ct = default)
    {
        var dir = _backupDir.TrimEnd('/');
        var fileName = $"{SanitizeFileNamePart(_databaseName)}_{DateTime.UtcNow:yyyyMMdd_HHmmss}.bak";
        var filePath = $"{dir}/{fileName}";

        // Asegurar que el dir existe
        await _db.Database.ExecuteSqlRawAsync(
            "EXEC master.dbo.xp_create_subdir @directory",
            new object[] { new SqlParameter("@directory", dir) }, ct);

        // El nombre de BD no se puede parametrizar en BACKUP DATABASE: va escapado con corchetes
        // (QuoteName) y ademas proviene de configuracion del servidor, no de input del usuario.
#pragma warning disable EF1002 // identificador escapado a mano; el resto va parametrizado
        await _db.Database.ExecuteSqlRawAsync(
            $"BACKUP DATABASE {QuoteName(_databaseName)} TO DISK = @file WITH FORMAT, INIT, COMPRESSION, NAME = @name",
            new object[]
            {
                new SqlParameter("@file", filePath),
                new SqlParameter("@name", fileName)
            }, ct);
#pragma warning restore EF1002

        // A2: SqlQuery<T> escalar compone el SQL como subquery y exige que la columna se llame [Value]
        // (EF genera SELECT TOP(1) [t].[Value] FROM (...) AS [t] -> "Invalid column name 'Value'").
        // Ademas backup_size es numeric(20,0): sin CAST a bigint revienta con InvalidCastException.
        var dbName = _databaseName;
        var sizeBytes = await _db.Database
            .SqlQuery<long>($@"
                SELECT TOP 1 ISNULL(CAST(backup_size AS bigint), 0) AS [Value]
                FROM msdb.dbo.backupset
                WHERE database_name = {dbName}
                ORDER BY backup_finish_date DESC")
            .FirstOrDefaultAsync(ct);

        return new BackupResult(fileName, filePath, sizeBytes, DateTime.UtcNow);
    }

    public async Task<IReadOnlyList<BackupFileDto>> ListBackupsAsync(CancellationToken ct = default)
    {
        var dbName = _databaseName;

        // A2: mismo CAST a bigint que arriba. Se descartan filas sin backup_finish_date
        // para no materializar NULL en un DateTime no anulable.
        var rows = await _db.Database.SqlQuery<BackupHistoryRow>($@"
            SELECT TOP 50
                bmf.physical_device_name AS FilePath,
                ISNULL(CAST(bs.backup_size AS bigint), 0) AS SizeBytes,
                bs.backup_finish_date AS CreatedAtUtc
            FROM msdb.dbo.backupset bs
            INNER JOIN msdb.dbo.backupmediafamily bmf ON bs.media_set_id = bmf.media_set_id
            WHERE bs.database_name = {dbName} AND bs.backup_finish_date IS NOT NULL
            ORDER BY bs.backup_finish_date DESC").ToListAsync(ct);

        return rows.Select(r => new BackupFileDto(
            Path.GetFileName(r.FilePath ?? ""),
            r.FilePath ?? "",
            r.SizeBytes,
            DateTime.SpecifyKind(r.CreatedAtUtc, DateTimeKind.Utc)
        )).ToList();
    }

    public async Task<IntegrityReport> CheckIntegrityAsync(CancellationToken ct = default)
    {
        var findings = new List<IntegrityFinding>();
        var checkedRows = 0;

        // B3: antes se calculaba el HMAC y se comparaba contra string vacio (imposible), asi que
        // mismatches era SIEMPRE 0 y la UI decia "SYSTEM INTEGRITY OK" pasara lo que pasara.
        // Ahora se compara contra el sello persistido en la fila, en tiempo constante.
        var orders = await _db.Orders.AsNoTracking().OrderBy(o => o.Id).ToListAsync(ct);

        foreach (var o in orders)
        {
            checkedRows++;

            if (string.IsNullOrEmpty(o.RowHmac))
            {
                findings.Add(new IntegrityFinding("Orders", o.Id,
                    "Fila sin sello de integridad (anterior al sellado HMAC o insertada fuera de la aplicacion)"));
                continue;
            }

            if (!RowIntegrity.Verify(_hmacKey, o.IntegrityPayload(), o.RowHmac))
                findings.Add(new IntegrityFinding("Orders", o.Id,
                    "HMAC no coincide: la fila fue alterada fuera de la aplicacion"));
        }

        return new IntegrityReport(
            DateTime.UtcNow.ToString("O"),
            checkedRows,
            findings.Count,
            findings
        );
    }

    private string? TryGetCatalogFromConnection()
    {
        try { return _db.Database.GetDbConnection().Database; }
        catch { return null; }
    }

    private static string? NullIfBlank(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    /// <summary>Escapa un identificador de SQL Server (equivalente a QUOTENAME).</summary>
    private static string QuoteName(string identifier) => $"[{identifier.Replace("]", "]]")}]";

    private static string SanitizeFileNamePart(string value)
    {
        var clean = new string(value.Where(c => char.IsLetterOrDigit(c) || c is '_' or '-').ToArray());
        return string.IsNullOrEmpty(clean) ? DefaultDatabaseName : clean;
    }

    private class BackupHistoryRow
    {
        public string? FilePath { get; set; }
        public long SizeBytes { get; set; }
        public DateTime CreatedAtUtc { get; set; }
    }
}

/// <summary>
/// B3: sellado/verificacion HMAC-SHA256 de filas criticas. La clave sale de configuracion
/// (Maintenance:HmacKey); el fallback existe solo para que el entorno de desarrollo arranque.
/// </summary>
public static class RowIntegrity
{
    public const string KeyConfigPath = "Maintenance:HmacKey";

    private const string DevFallbackKey = "DEV_HMAC_KEY_change_in_prod_at_least_32_bytes";

    public static byte[] ResolveKey(IConfiguration config)
    {
        var raw = config[KeyConfigPath];
        if (string.IsNullOrWhiteSpace(raw)) raw = DevFallbackKey;
        return Encoding.UTF8.GetBytes(raw);
    }

    public static string Compute(byte[] key, string payload)
    {
        using var hmac = new HMACSHA256(key);
        return Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes(payload)));
    }

    public static bool Verify(byte[] key, string payload, string? storedHex)
    {
        if (string.IsNullOrWhiteSpace(storedHex)) return false;

        var expected = Encoding.UTF8.GetBytes(Compute(key, payload));
        var actual = Encoding.UTF8.GetBytes(storedHex);

        return expected.Length == actual.Length
               && CryptographicOperations.FixedTimeEquals(expected, actual);
    }
}
