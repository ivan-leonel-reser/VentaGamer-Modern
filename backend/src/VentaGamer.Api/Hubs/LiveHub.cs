using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using VentaGamer.Application.Notifications;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Api.Hubs;

/// <summary>
/// Canal en vivo del sitio (U4): una sola conexion por pestaña.
/// <list type="bullet">
/// <item><c>stockChanged</c> a todos (el catalogo es publico).</item>
/// <item><c>notification</c> y <c>orderChanged</c> solo al usuario dueño (Clients.User usa el
/// NameIdentifier del JWT). Los anonimos simplemente no reciben esos.</item>
/// </list>
/// El cliente no invoca metodos: es solo de bajada.
/// </summary>
[AllowAnonymous]
public sealed class LiveHub : Hub
{
}

public sealed class SignalRRealtimeNotifier : IRealtimeNotifier
{
    private readonly IHubContext<LiveHub> _hub;

    public SignalRRealtimeNotifier(IHubContext<LiveHub> hub) => _hub = hub;

    public Task StockChangedAsync(IReadOnlyList<StockLevelDto> levels, CancellationToken ct = default)
        => _hub.Clients.All.SendAsync("stockChanged", levels, ct);

    public Task NotificationCreatedAsync(int userId, NotificationDto notification, CancellationToken ct = default)
        => _hub.Clients.User(userId.ToString(System.Globalization.CultureInfo.InvariantCulture)).SendAsync("notification", notification, ct);

    public Task OrderChangedAsync(int userId, int orderId, OrderStatus status, CancellationToken ct = default)
        => _hub.Clients.User(userId.ToString(System.Globalization.CultureInfo.InvariantCulture)).SendAsync("orderChanged", new { orderId, status }, ct);

    /// <summary>El asistente propuso una accion de escritura: el front muestra Confirmar / Rechazar.</summary>
    public Task AiActionProposedAsync(int userId, VentaGamer.Application.Ai.AiActionDto action, CancellationToken ct = default)
        => _hub.Clients.User(userId.ToString(System.Globalization.CultureInfo.InvariantCulture)).SendAsync("aiActionProposed", action, ct);
}
