using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Api.Auth;
using VentaGamer.Application.Notifications;

namespace VentaGamer.Api.Controllers;

/// <summary>Bandeja de avisos del usuario. Los nuevos llegan tambien en vivo por /hubs/live.</summary>
[ApiController]
[Route("api/[controller]")]
[Authorize]
public class NotificationsController : ControllerBase
{
    private readonly INotificationService _service;

    public NotificationsController(INotificationService service) => _service = service;

    [HttpGet]
    public async Task<ActionResult<NotificationInbox>> Get([FromQuery] bool unreadOnly = false,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 20, CancellationToken ct = default)
        => Ok(await _service.GetInboxAsync(User.GetUserId(), unreadOnly, page, pageSize, ct));

    [HttpPost("{id:int}/read")]
    public async Task<IActionResult> MarkRead(int id, CancellationToken ct)
    {
        await _service.MarkReadAsync(User.GetUserId(), id, ct);
        return NoContent();
    }

    /// <summary>Marca todo como leido. Devuelve cuantos cambiaron.</summary>
    [HttpPost("read-all")]
    public async Task<ActionResult<object>> MarkAllRead(CancellationToken ct)
        => Ok(new { updated = await _service.MarkAllReadAsync(User.GetUserId(), ct) });
}
