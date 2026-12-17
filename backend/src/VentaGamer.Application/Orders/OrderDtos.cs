using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Application.Orders;

public record OrderDto(
    int Id,
    string OrderNumber,
    DateTime PlacedAtUtc,
    decimal Total,
    IReadOnlyList<OrderItemDto> Items,
    string CustomerUsername
)
{
    /// <summary>Estado actual del pedido (U4).</summary>
    public OrderStatus Status { get; init; } = OrderStatus.Placed;

    public IReadOnlyList<OrderStatusChangeDto> StatusHistory { get; init; } = [];

    /// <summary>Transiciones que ESTE solicitante puede pedir ahora (cliente: solo cancelar un pedido recien hecho).</summary>
    public IReadOnlyList<OrderStatus> AllowedTransitions { get; init; } = [];

    /// <summary>Version (rowversion en base64). Se manda como ETag y se exige en If-Match para cambiar el estado.</summary>
    public string Version { get; init; } = "";

    /// <summary>Hipermedia (HATEOAS, restriccion "interfaz uniforme" de REST): que se puede hacer desde aca.</summary>
    [JsonPropertyName("_links")]
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyDictionary<string, LinkDto>? Links { get; init; }
}

public record OrderItemDto(
    int ProductId,
    string ProductTitle,
    decimal UnitPrice,
    int Quantity,
    decimal LineTotal
);

public record OrderStatusChangeDto(OrderStatus? From, OrderStatus To, DateTime ChangedAtUtc, string? ChangedBy, string? Note);

/// <summary>Enlace hipermedia: a donde y con que metodo.</summary>
public record LinkDto(string Href, string Method = "GET", string? Title = null);

/// <summary>Resultado del checkout: el pedido y si fue una repeticion idempotente (misma Idempotency-Key).</summary>
public record CheckoutResult(OrderDto Order, bool Replayed);

/// <summary>Pedido de cambio de estado (PATCH /api/orders/{id}/status).</summary>
public record ChangeOrderStatusRequest(
    [Required(ErrorMessage = "Indica el estado nuevo")]
    OrderStatus? Status,

    [StringLength(300, ErrorMessage = "La nota admite hasta 300 caracteres")]
    string? Note = null
);

/// <summary>Quien pide: su id y si puede administrar pedidos (orders.manage) o verlos todos (orders.read.all).</summary>
public record OrderRequester(int UserId, bool CanManage, bool CanReadAll);

public record OrderPage(IReadOnlyList<OrderDto> Items, int Page, int PageSize, int TotalItems);
