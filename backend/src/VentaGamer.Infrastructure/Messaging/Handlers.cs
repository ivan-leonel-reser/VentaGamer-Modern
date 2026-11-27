using System.Globalization;
using System.Text.Json;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using VentaGamer.Application.Notifications;
using VentaGamer.Domain.Entities;
using VentaGamer.Domain.Enums;
using VentaGamer.Infrastructure.Notifications;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Messaging;

/// <summary>Stock en vivo (U4): el catalogo abierto en cualquier navegador se actualiza solo.</summary>
public sealed class StockBroadcastHandler : IOutboxHandler
{
    private readonly IRealtimeNotifier _realtime;

    public StockBroadcastHandler(IRealtimeNotifier realtime) => _realtime = realtime;

    public string Name => "stock-en-vivo";

    public bool CanHandle(string type) => type == IntegrationEvents.StockChanged;

    public Task HandleAsync(OutboxEnvelope message, CancellationToken ct)
    {
        var e = JsonSerializer.Deserialize<IntegrationEvents.StockChangedV1>(message.Payload, IntegrationEvents.Json)
                ?? throw new JsonException("stock.changed.v1 vacio");
        return _realtime.StockChangedAsync(e.Products.Select(p => new StockLevelDto(p.ProductId, p.Stock)).ToList(), ct);
    }
}

/// <summary>
/// Avisos de pedidos (U6): guarda el aviso en la bandeja del usuario y se lo empuja si esta
/// conectado. Idempotente por (evento, usuario).
/// </summary>
public sealed class OrderNotificationsHandler : IOutboxHandler
{
    private readonly AppDbContext _db;
    private readonly IRealtimeNotifier _realtime;

    public OrderNotificationsHandler(AppDbContext db, IRealtimeNotifier realtime)
    {
        _db = db;
        _realtime = realtime;
    }

    public string Name => "avisos-de-pedidos";

    public bool CanHandle(string type) => type is IntegrationEvents.OrderPlaced or IntegrationEvents.OrderStatusChanged;

    public async Task HandleAsync(OutboxEnvelope message, CancellationToken ct)
    {
        int userId, orderId;
        OrderStatus status;
        string title, body;

        if (message.Type == IntegrationEvents.OrderPlaced)
        {
            var e = JsonSerializer.Deserialize<IntegrationEvents.OrderPlacedV1>(message.Payload, IntegrationEvents.Json)!;
            (userId, orderId, status) = (e.UserId, e.OrderId, OrderStatus.Placed);
            title = $"Recibimos tu pedido {e.OrderNumber}";
            body = string.Create(CultureInfo.InvariantCulture,
                $"{e.Lines.Sum(l => l.Quantity)} producto(s) por US$ {e.Total:N2}. Te avisamos cuando se acredite el pago.");
        }
        else
        {
            var e = JsonSerializer.Deserialize<IntegrationEvents.OrderStatusChangedV1>(message.Payload, IntegrationEvents.Json)!;
            (userId, orderId, status) = (e.UserId, e.OrderId, e.To);
            (title, body) = e.To switch
            {
                OrderStatus.Paid => ($"Pago acreditado: {e.OrderNumber}", "Ya estamos preparando tu pedido."),
                OrderStatus.Shipped => ($"Tu pedido {e.OrderNumber} esta en camino", "Lo despachamos. Revisa el detalle para seguirlo."),
                OrderStatus.Delivered => ($"Pedido {e.OrderNumber} entregado", "¡Que lo disfrutes! Si algo no anda, escribinos."),
                OrderStatus.Cancelled => ($"Pedido {e.OrderNumber} cancelado", "El stock se libero. Si no fuiste vos, escribinos."),
                _ => ($"Tu pedido {e.OrderNumber} cambio de estado", $"Estado nuevo: {e.To}."),
            };
        }

        var notification = new Notification(userId, message.Type == IntegrationEvents.OrderPlaced ? "order.placed" : "order.status",
            title, body, $"/orders/{orderId}", message.Id);
        _db.Notifications.Add(notification);
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 })
        {
            // Ya se proceso este evento en un intento anterior: no se duplica el aviso ni el push.
            _db.Entry(notification).State = EntityState.Detached;
            return;
        }

        await _realtime.NotificationCreatedAsync(userId, NotificationService.ToDto(notification), ct);
        await _realtime.OrderChangedAsync(userId, orderId, status, ct);
    }
}
