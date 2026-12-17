using VentaGamer.Application.Common;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Application.Notifications;

public record NotificationDto(int Id, string Kind, string Title, string Body, string? Link, DateTime CreatedAtUtc, bool Read);

public record NotificationInbox(IReadOnlyList<NotificationDto> Items, int UnreadCount, int TotalItems, int Page, int PageSize);

public record StockLevelDto(int ProductId, int Stock);

public interface INotificationService
{
    Task<NotificationInbox> GetInboxAsync(int userId, bool unreadOnly, int page, int pageSize, CancellationToken ct = default);
    Task MarkReadAsync(int userId, int notificationId, CancellationToken ct = default);
    Task<int> MarkAllReadAsync(int userId, CancellationToken ct = default);
}

/// <summary>
/// Empuje en tiempo real hacia los clientes conectados. La implementacion real (SignalR) vive en
/// la Api; Infrastructure solo conoce este contrato, asi un worker o un test pueden usar la nula.
/// </summary>
public interface IRealtimeNotifier
{
    Task StockChangedAsync(IReadOnlyList<StockLevelDto> levels, CancellationToken ct = default);
    Task NotificationCreatedAsync(int userId, NotificationDto notification, CancellationToken ct = default);
    Task OrderChangedAsync(int userId, int orderId, OrderStatus status, CancellationToken ct = default);
    Task AiActionProposedAsync(int userId, VentaGamer.Application.Ai.AiActionDto action, CancellationToken ct = default);
}

public class NotificationNotFoundException : AppException
{
    public NotificationNotFoundException(int id)
        : base("aviso_no_encontrado", ProblemKind.NotFound, $"El aviso {id} no existe") { }
}
