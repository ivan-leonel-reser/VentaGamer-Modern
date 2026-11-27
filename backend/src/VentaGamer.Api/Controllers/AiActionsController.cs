using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Api.Auth;
using VentaGamer.Application.Ai;

namespace VentaGamer.Api.Controllers;

/// <summary>
/// Propuestas de escritura del asistente (human-in-the-loop). Llegan en vivo por /hubs/live
/// (evento <c>aiActionProposed</c>); este listado sirve para recuperarlas al recargar.
/// Vencen a los 10 minutos.
/// </summary>
[ApiController]
[Route("api/ai/actions")]
[Authorize(Policy = "chat.use")]
public class AiActionsController : ControllerBase
{
    private readonly IAiActionService _service;

    public AiActionsController(IAiActionService service) => _service = service;

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<AiActionDto>>> GetPending(CancellationToken ct)
        => Ok(await _service.GetPendingAsync(User.GetUserId(), ct));

    /// <summary>Ejecuta la propuesta. 409 accion_no_pendiente si ya se resolvio o vencio.</summary>
    [HttpPost("{id:guid}/confirm")]
    [Authorize(Policy = "cart.use")]
    public async Task<ActionResult<AiActionResult>> Confirm(Guid id, CancellationToken ct)
        => Ok(await _service.ConfirmAsync(User.GetUserId(), id, ct));

    [HttpPost("{id:guid}/reject")]
    public async Task<ActionResult<AiActionDto>> Reject(Guid id, CancellationToken ct)
        => Ok(await _service.RejectAsync(User.GetUserId(), id, ct));
}
