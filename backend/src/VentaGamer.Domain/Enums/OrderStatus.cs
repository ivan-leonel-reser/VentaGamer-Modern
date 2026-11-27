using System.Text.Json.Serialization;

namespace VentaGamer.Domain.Enums;

/// <summary>
/// Ciclo de vida del pedido (U4). Se persiste como string y viaja como string en el JSON.
/// <code>
/// Placed ──► Paid ──► Shipped ──► Delivered
///   │          │
///   └──────────┴──► Cancelled   (devuelve el stock)
/// </code>
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<OrderStatus>))]
public enum OrderStatus
{
    /// <summary>Compra confirmada desde el carrito; stock ya descontado.</summary>
    Placed,
    Paid,
    Shipped,
    Delivered,
    Cancelled,
}
