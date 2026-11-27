using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Application.Maintenance;

namespace VentaGamer.Api.Controllers;

/// <summary>
/// Backup e integridad. Un error SQL nunca vuelve crudo al cliente: el manejador global lo loguea
/// y responde un ProblemDetails generico (A2/C1).
/// </summary>
[ApiController]
[Route("api/maintenance")]
public class MaintenanceController : ControllerBase
{
    private readonly IMaintenanceService _service;

    public MaintenanceController(IMaintenanceService service) => _service = service;

    [HttpPost("backup")]
    [Authorize(Policy = "backup.manage")]
    public async Task<ActionResult<BackupResult>> CreateBackup(CancellationToken ct)
    {
        var result = await _service.CreateBackupAsync(ct);
        return Created("/api/maintenance/backups", result);
    }

    [HttpGet("backups")]
    [Authorize(Policy = "backup.manage")]
    public async Task<ActionResult<IReadOnlyList<BackupFileDto>>> ListBackups(CancellationToken ct)
        => Ok(await _service.ListBackupsAsync(ct));

    [HttpGet("integrity")]
    [Authorize(Policy = "integrity.check")]
    public async Task<ActionResult<IntegrityReport>> CheckIntegrity(CancellationToken ct)
        => Ok(await _service.CheckIntegrityAsync(ct));

    /// <summary>Re-sella con la clave/formato vigente las filas validas (nunca las adulteradas).</summary>
    [HttpPost("integrity/reseal")]
    [Authorize(Policy = "backup.manage")]
    public async Task<ActionResult<ResealResult>> Reseal(CancellationToken ct)
        => Ok(await _service.ResealAsync(ct));
}
