using Microsoft.EntityFrameworkCore;
using VentaGamer.Application.Notifications;
using VentaGamer.Domain.Entities;
using VentaGamer.Domain.Enums;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Notifications;

public class NotificationService : INotificationService
{
    public const int MaxPageSize = 50;

    private readonly AppDbContext _db;

    public NotificationService(AppDbContext db) => _db = db;

    public async Task<NotificationInbox> GetInboxAsync(int userId, bool unreadOnly, int page, int pageSize, CancellationToken ct = default)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, MaxPageSize);

        var mine = _db.Notifications.AsNoTracking().Where(n => n.UserId == userId);
        var unread = await mine.CountAsync(n => n.ReadAtUtc == null, ct);
        var query = unreadOnly ? mine.Where(n => n.ReadAtUtc == null) : mine;
        var total = unreadOnly ? unread : await query.CountAsync(ct);

        var items = await query
            .OrderByDescending(n => n.CreatedAtUtc).ThenByDescending(n => n.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(n => new NotificationDto(n.Id, n.Kind, n.Title, n.Body, n.Link, n.CreatedAtUtc, n.ReadAtUtc != null))
            .ToListAsync(ct);

        return new NotificationInbox(items, unread, total, page, pageSize);
    }

    public async Task MarkReadAsync(int userId, int notificationId, CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        var affected = await _db.Notifications
            .Where(n => n.Id == notificationId && n.UserId == userId)
            .ExecuteUpdateAsync(s => s.SetProperty(n => n.ReadAtUtc, n => n.ReadAtUtc ?? now), ct);
        if (affected == 0) throw new NotificationNotFoundException(notificationId);
    }

    public Task<int> MarkAllReadAsync(int userId, CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;
        return _db.Notifications
            .Where(n => n.UserId == userId && n.ReadAtUtc == null)
            .ExecuteUpdateAsync(s => s.SetProperty(n => n.ReadAtUtc, _ => now), ct);
    }

    internal static NotificationDto ToDto(Notification n) => new(n.Id, n.Kind, n.Title, n.Body, n.Link, n.CreatedAtUtc, n.ReadAtUtc != null);
}

/// <summary>Sin clientes en tiempo real (tests, herramientas de linea de comandos).</summary>
public sealed class NullRealtimeNotifier : IRealtimeNotifier
{
    public Task StockChangedAsync(IReadOnlyList<StockLevelDto> levels, CancellationToken ct = default) => Task.CompletedTask;
    public Task NotificationCreatedAsync(int userId, NotificationDto notification, CancellationToken ct = default) => Task.CompletedTask;
    public Task OrderChangedAsync(int userId, int orderId, OrderStatus status, CancellationToken ct = default) => Task.CompletedTask;
    public Task AiActionProposedAsync(int userId, VentaGamer.Application.Ai.AiActionDto action, CancellationToken ct = default) => Task.CompletedTask;
}
