namespace VentaGamer.Application.Maintenance;

public interface IMaintenanceService
{
    Task<BackupResult> CreateBackupAsync(CancellationToken ct = default);
    Task<IReadOnlyList<BackupFileDto>> ListBackupsAsync(CancellationToken ct = default);
    Task<IntegrityReport> CheckIntegrityAsync(CancellationToken ct = default);
    Task<ResealResult> ResealAsync(CancellationToken ct = default);
}

public record BackupResult(string FileName, string FilePath, long SizeBytes, DateTime CreatedAtUtc);
public record BackupFileDto(string FileName, string FilePath, long SizeBytes, DateTime CreatedAtUtc);

public record IntegrityReport(
    string ComputedAtUtc,
    int TotalRowsChecked,
    /// <summary>Problemas reales: filas adulteradas, sin sello o con total inconsistente.</summary>
    int Mismatches,
    IReadOnlyList<IntegrityFinding> Findings
)
{
    /// <summary>Filas validas que conviene volver a sellar (clave anterior o formato v1).</summary>
    public int Resealable { get; init; }
}

public record ResealResult(int Resealed, int Skipped);

public static class IntegrityFindingKind
{
    public const string Tampered = "tampered";
    public const string Missing = "missing";
    public const string TotalMismatch = "total_mismatch";
    public const string PreviousKey = "previous_key";
    public const string LegacyFormat = "legacy_format";
}

public record IntegrityFinding(string Table, int RowId, string Reason, string Kind = IntegrityFindingKind.Tampered);
