using System.Text.Json;
using VentaGamer.Domain.Entities;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Infrastructure.Messaging;

/// <summary>
/// Contratos de los eventos de integracion que salen por el Outbox. Son el "mensaje" del estilo
/// orientado a mensajes: versionados por nombre (<c>order.placed.v1</c>) para poder evolucionar
/// el formato sin romper a los consumidores.
/// </summary>
public static class IntegrationEvents
{
    public const string OrderPlaced = "order.placed.v1";
    public const string OrderStatusChanged = "order.status-changed.v1";
    public const string StockChanged = "stock.changed.v1";
    public const string PriceChanged = "price.changed.v1";

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public record OrderLine(int ProductId, int Quantity, decimal UnitPrice);
    public record OrderPlacedV1(int OrderId, string OrderNumber, int UserId, decimal Total, DateTime PlacedAtUtc, IReadOnlyList<OrderLine> Lines);
    public record OrderStatusChangedV1(int OrderId, string OrderNumber, int UserId, OrderStatus From, OrderStatus To, DateTime ChangedAtUtc);
    public record StockLevel(int ProductId, int Stock);
    public record StockChangedV1(IReadOnlyList<StockLevel> Products, string Reason);
    public record PriceChangedV1(int ProductId, decimal OldPrice, decimal NewPrice);

    public static OutboxMessage Message<T>(string type, T payload) => new(type, JsonSerializer.Serialize(payload, Json));
}
