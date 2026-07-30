using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class HealthController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly ILogger<HealthController> _log;

    public HealthController(AppDbContext db, ILogger<HealthController> log)
    {
        _db = db;
        _log = log;
    }

    /// <summary>
    /// Endpoint publico: devuelve solo ok/fail. El detalle del error de BD (host, puerto,
    /// usuario) queda en el log del servidor con un correlation id (M-7).
    /// </summary>
    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken ct)
    {
        var dbOk = false;
        string? correlationId = null;

        try
        {
            dbOk = await _db.Database.CanConnectAsync(ct);
            if (!dbOk)
            {
                correlationId = NewCorrelationId();
                _log.LogError("Health check: la BD no acepta conexiones (correlationId={CorrelationId})", correlationId);
            }
        }
        catch (Exception ex)
        {
            correlationId = NewCorrelationId();
            _log.LogError(ex, "Health check: fallo la conexion a la BD (correlationId={CorrelationId})", correlationId);
        }

        return Ok(new
        {
            status = dbOk ? "ok" : "degraded",
            service = "VentaGamer.Api",
            version = "1.0.0",
            timestamp = DateTime.UtcNow,
            checks = new { database = dbOk ? "ok" : "fail" },
            correlationId,
        });
    }

    private static string NewCorrelationId() => Guid.NewGuid().ToString("N")[..12];
}
