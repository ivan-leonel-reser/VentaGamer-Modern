using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Application.Audit;

namespace VentaGamer.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(Policy = "audit.read")]
public class AuditController : ControllerBase
{
    private readonly IAuditService _service;
    public AuditController(IAuditService service) => _service = service;

    [HttpGet]
    public async Task<IActionResult> Search(
        [FromQuery, StringLength(40)] string? username,
        [FromQuery, StringLength(50)] string? module,
        [FromQuery] DateTime? from,
        [FromQuery] DateTime? to,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 50,
        CancellationToken ct = default)
    {
        // M6 (lado consulta): AuditLog.EventUtc se guarda en UTC, pero el model binder entrega
        // "...Z" como Kind=Local y una fecha sin zona como Unspecified. Comparar eso contra la
        // columna corria el filtro el offset del server. Se normaliza todo a UTC antes de filtrar.
        var result = await _service.SearchAsync(
            new AuditFilterRequest(username, module, ToUtc(from), ToUtc(to), page, pageSize), ct);
        return Ok(result);
    }

    private static DateTime? ToUtc(DateTime? value) => value?.Kind switch
    {
        null => null,
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.Value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value.Value, DateTimeKind.Utc)
    };
}
