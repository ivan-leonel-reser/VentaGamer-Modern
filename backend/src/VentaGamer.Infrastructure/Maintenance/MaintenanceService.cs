using System.Security.Cryptography;
using System.Text;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using System.Globalization;
using VentaGamer.Application.Maintenance;
using VentaGamer.Domain.Entities;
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
    private readonly RowIntegrityKeyRing _keys;

    public MaintenanceService(AppDbContext db, IConfiguration config, RowIntegrityKeyRing keys)
    {
        _db = db;
        _backupDir = NullIfBlank(config["Maintenance:BackupDirectory"]) ?? DefaultBackupDir;

        // A2: el nombre estaba hardcodeado en el BACKUP DATABASE y en los filtros de msdb.
        // Prioridad: configuracion explicita -> catalogo del connection string -> fallback historico.
        _databaseName = NullIfBlank(config["Maintenance:DatabaseName"])
                        ?? NullIfBlank(TryGetCatalogFromConnection())
                        ?? DefaultDatabaseName;

        _keys = keys;
    }

    /// <summary>Un BACKUP de una base mediana tarda mas que los 30 s por defecto de ADO.NET.</summary>
    internal static readonly TimeSpan BackupCommandTimeout = TimeSpan.FromMinutes(10);

    public async Task<BackupResult> CreateBackupAsync(CancellationToken ct = default)
    {
        var dir = _backupDir.TrimEnd('/');
        // A10: con precision de segundos, dos backups en el mismo segundo compartian nombre y el
        // segundo (WITH INIT) pisaba al primero. Milisegundos + sufijo aleatorio.
        var startedAtUtc = DateTime.UtcNow;
        var fileName = string.Create(CultureInfo.InvariantCulture,
            $"{SanitizeFileNamePart(_databaseName)}_{startedAtUtc:yyyyMMdd_HHmmss_fff}_{Guid.NewGuid().ToString("N")[..6]}.bak");
        var filePath = $"{dir}/{fileName}";

        // Asegurar que el dir existe
        await _db.Database.ExecuteSqlRawAsync(
            "EXEC master.dbo.xp_create_subdir @directory",
            new object[] { new SqlParameter("@directory", dir) }, ct);

        var previousTimeout = _db.Database.GetCommandTimeout();
        _db.Database.SetCommandTimeout(BackupCommandTimeout);
        try
        {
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
        }
        finally
        {
            _db.Database.SetCommandTimeout(previousTimeout);
        }

        // A10: el tamaño se busca por el NAME de ESTE backup (antes: el ultimo de la base, que con
        // dos backups simultaneos podia ser el otro). backup_size es numeric(20,0): CAST a bigint.
        var dbName = _databaseName;
        var sizeBytes = await _db.Database
            .SqlQuery<long>($@"
                SELECT TOP 1 ISNULL(CAST(backup_size AS bigint), 0) AS [Value]
                FROM msdb.dbo.backupset
                WHERE database_name = {dbName} AND name = {fileName}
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
                -- A10: backup_finish_date es hora LOCAL del servidor SQL; time_zone es su offset
                -- respecto de UTC en intervalos de 15 min (127 = desconocido).
                CASE WHEN bs.time_zone = 127 THEN bs.backup_finish_date
                     ELSE DATEADD(MINUTE, -15 * bs.time_zone, bs.backup_finish_date) END AS CreatedAtUtc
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

    private const int IntegrityBatchSize = 500;

    public async Task<IntegrityReport> CheckIntegrityAsync(CancellationToken ct = default)
    {
        var findings = new List<IntegrityFinding>();
        var checkedRows = 0;
        var resealable = 0;

        // B3: se compara contra el sello persistido, en tiempo constante.
        // A10: por lotes (antes se cargaba la tabla entera en memoria) y con los items (sello v2).
        var lastId = 0;
        while (true)
        {
            var batch = await _db.Orders.AsNoTracking()
                .Include(o => o.Items)
                .Where(o => o.Id > lastId)
                .OrderBy(o => o.Id)
                .Take(IntegrityBatchSize)
                .AsSplitQuery()
                .ToListAsync(ct);
            if (batch.Count == 0) break;
            lastId = batch[^1].Id;

            foreach (var o in batch)
            {
                checkedRows++;

                if (!o.TotalMatchesItems())
                    findings.Add(new IntegrityFinding("Orders", o.Id,
                        "El total no coincide con la suma de los items", IntegrityFindingKind.TotalMismatch));

                switch (_keys.Verify(o.IntegrityPayload(), o.RowHmac))
                {
                    case RowSealStatus.Missing:
                        findings.Add(new IntegrityFinding("Orders", o.Id,
                            "Fila sin sello de integridad (anterior al sellado HMAC o insertada fuera de la aplicacion)",
                            IntegrityFindingKind.Missing));
                        break;
                    case RowSealStatus.Tampered:
                        findings.Add(new IntegrityFinding("Orders", o.Id,
                            "HMAC no coincide: la fila fue alterada fuera de la aplicacion", IntegrityFindingKind.Tampered));
                        break;
                    case RowSealStatus.ValidWithPreviousKey:
                        resealable++;
                        findings.Add(new IntegrityFinding("Orders", o.Id,
                            "Sellada con una clave anterior: es valida; usa 'Volver a sellar' para pasarla a la clave vigente",
                            IntegrityFindingKind.PreviousKey));
                        break;
                    case RowSealStatus.Valid when o.HmacVersion < Order.CurrentHmacVersion:
                        resealable++;
                        findings.Add(new IntegrityFinding("Orders", o.Id,
                            "Sello en formato v1 (no cubre los items): usa 'Volver a sellar' para protegerlos",
                            IntegrityFindingKind.LegacyFormat));
                        break;
                }
            }
        }

        var problems = findings.Count(f => f.Kind is IntegrityFindingKind.Tampered or IntegrityFindingKind.Missing or IntegrityFindingKind.TotalMismatch);
        return new IntegrityReport(DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture), checkedRows, problems, findings)
        {
            Resealable = resealable,
        };
    }

    /// <summary>
    /// Vuelve a sellar con la clave y el formato vigentes SOLO las filas cuyo sello actual es
    /// valido (clave anterior o formato v1). Una fila adulterada o sin sello nunca se sella:
    /// eso "lavaria" la adulteracion.
    /// </summary>
    public async Task<ResealResult> ResealAsync(CancellationToken ct = default)
    {
        var resealed = 0;
        var skipped = 0;
        var lastId = 0;
        while (true)
        {
            var batch = await _db.Orders
                .Include(o => o.Items)
                .Where(o => o.Id > lastId)
                .OrderBy(o => o.Id)
                .Take(IntegrityBatchSize)
                .AsSplitQuery()
                .ToListAsync(ct);
            if (batch.Count == 0) break;
            lastId = batch[^1].Id;

            foreach (var o in batch)
            {
                var status = _keys.Verify(o.IntegrityPayload(), o.RowHmac);
                var needs = status == RowSealStatus.ValidWithPreviousKey
                            || (status == RowSealStatus.Valid && o.HmacVersion < Order.CurrentHmacVersion);
                if (!needs) { if (status is RowSealStatus.Tampered or RowSealStatus.Missing) skipped++; continue; }
                if (!o.TotalMatchesItems()) { skipped++; continue; }

                o.SealIntegrity(_keys.Seal(o.IntegrityPayload(Order.CurrentHmacVersion)), Order.CurrentHmacVersion);
                resealed++;
            }
            await _db.SaveChangesAsync(ct);
            _db.ChangeTracker.Clear();
        }
        return new ResealResult(resealed, skipped);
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
/// Llavero de claves HMAC para el sellado de filas criticas (B3).
/// <para>
/// Etapa 13 (A1): fuera de Development NO hay clave de respaldo. Antes, si faltaba
/// <c>Maintenance:HmacKey</c> se usaba una constante publicada en el repo, asi que cualquiera
/// podia recalcular el sello de una fila adulterada y el chequeo de integridad daba OK.
/// </para>
/// <para>
/// Rotacion: <c>Maintenance:HmacPreviousKeys:0..n</c> lista claves viejas que solo se usan para
/// VERIFICAR. Una fila que valida con una clave vieja se informa como "sellada con clave anterior"
/// en vez de "alterada", y se vuelve a sellar con la vigente desde el chequeo de integridad.
/// </para>
/// </summary>
public sealed class RowIntegrityKeyRing
{
    public const string KeyConfigPath = "Maintenance:HmacKey";
    public const string PreviousKeysConfigPath = "Maintenance:HmacPreviousKeys";
    public const int MinKeyBytes = 32;

    /// <summary>Solo Development. Nunca firma nada fuera de una maquina de desarrollo.</summary>
    internal const string DevelopmentOnlyKey = "DEV_HMAC_KEY_change_in_prod_at_least_32_bytes";

    public byte[] Current { get; }
    public IReadOnlyList<byte[]> Previous { get; }
    public bool UsingDevelopmentKey { get; }

    public RowIntegrityKeyRing(byte[] current, IReadOnlyList<byte[]>? previous = null, bool usingDevelopmentKey = false)
    {
        if (current.Length < MinKeyBytes)
            throw new InvalidOperationException($"{KeyConfigPath} debe tener al menos {MinKeyBytes} bytes.");
        Current = current;
        Previous = previous ?? [];
        UsingDevelopmentKey = usingDevelopmentKey;
    }

    public static RowIntegrityKeyRing FromConfiguration(IConfiguration config, bool isDevelopment)
    {
        var raw = config[KeyConfigPath];
        var usingDev = false;

        if (string.IsNullOrWhiteSpace(raw))
        {
            if (!isDevelopment)
                throw new InvalidOperationException(
                    $"{KeyConfigPath} no configurada. Definila por user-secrets (dev) o por la variable de " +
                    "entorno Maintenance__HmacKey (prod), con al menos 32 bytes aleatorios " +
                    "(openssl rand -base64 48). No existe valor por defecto fuera de Development.");
            raw = DevelopmentOnlyKey;
            usingDev = true;
        }

        var previous = config.GetSection(PreviousKeysConfigPath).Get<string[]>() ?? [];
        var previousKeys = previous
            .Where(k => !string.IsNullOrWhiteSpace(k))
            .Select(k => Encoding.UTF8.GetBytes(k))
            .ToList();

        // En Development la clave de desarrollo siempre verifica: los datos sellados antes de
        // configurar una clave propia no aparecen como "alterados".
        if (isDevelopment && !usingDev)
            previousKeys.Add(Encoding.UTF8.GetBytes(DevelopmentOnlyKey));

        return new RowIntegrityKeyRing(Encoding.UTF8.GetBytes(raw), previousKeys, usingDev);
    }

    public string Seal(string payload) => RowIntegrity.Compute(Current, payload);

    public RowSealStatus Verify(string payload, string? storedHex)
    {
        if (string.IsNullOrWhiteSpace(storedHex)) return RowSealStatus.Missing;
        if (RowIntegrity.Verify(Current, payload, storedHex)) return RowSealStatus.Valid;
        foreach (var key in Previous)
            if (RowIntegrity.Verify(key, payload, storedHex)) return RowSealStatus.ValidWithPreviousKey;
        return RowSealStatus.Tampered;
    }
}

public enum RowSealStatus { Valid, ValidWithPreviousKey, Missing, Tampered }

/// <summary>Primitivas HMAC-SHA256 (hex) con comparacion en tiempo constante.</summary>
public static class RowIntegrity
{
    public static string Compute(byte[] key, string payload)
        => Convert.ToHexString(HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(payload)));

    public static bool Verify(byte[] key, string payload, string? storedHex)
    {
        if (string.IsNullOrWhiteSpace(storedHex)) return false;

        var expected = Encoding.UTF8.GetBytes(Compute(key, payload));
        var actual = Encoding.UTF8.GetBytes(storedHex);

        return expected.Length == actual.Length
               && CryptographicOperations.FixedTimeEquals(expected, actual);
    }
}
