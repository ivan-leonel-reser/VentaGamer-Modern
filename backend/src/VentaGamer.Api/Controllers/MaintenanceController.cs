using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Application.Maintenance;

namespace VentaGamer.Api.Controllers;

[ApiController]
[Route("api/maintenance")]
public class MaintenanceController : ControllerBase
{
    private readonly IMaintenanceService _service;
    private readonly ILogger<MaintenanceController> _logger;

    public MaintenanceController(IMaintenanceService service, ILogger<MaintenanceController> logger)
    {
        _service = service;
        _logger = logger;
    }

    [HttpPost("backup")]
    [Authorize(Policy = "backup.manage")]
    public async Task<IActionResult> CreateBackup(CancellationToken ct)
    {
        try { return Ok(await _service.CreateBackupAsync(ct)); }
        catch (Exception ex)
        {
            // A2: el error SQL crudo se devolvia al cliente. Ahora va al log y afuera sale un mensaje neutro.
            _logger.LogError(ex, "Fallo la creacion del backup");
            return StatusCode(500, new { error = "backup_failed", message = "No se pudo crear el backup. Revisa el log del servidor." });
        }
    }

    [HttpGet("backups")]
    [Authorize(Policy = "backup.manage")]
    public async Task<IActionResult> ListBackups(CancellationToken ct)
    {
        try { return Ok(await _service.ListBackupsAsync(ct)); }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Fallo el listado de backups");
            return StatusCode(500, new { error = "backups_list_failed", message = "No se pudo leer el historial de backups." });
        }
    }

    [HttpGet("integrity")]
    [Authorize(Policy = "integrity.check")]
    public async Task<IActionResult> CheckIntegrity(CancellationToken ct)
    {
        try { return Ok(await _service.CheckIntegrityAsync(ct)); }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Fallo el chequeo de integridad");
            return StatusCode(500, new { error = "integrity_check_failed", message = "No se pudo completar el chequeo de integridad." });
        }
    }
}
