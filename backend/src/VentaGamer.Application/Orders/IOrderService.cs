using VentaGamer.Application.Common;
using VentaGamer.Domain.Enums;
namespace VentaGamer.Application.Orders;

public interface IOrderService
{
    /// <summary>
    /// Crea un pedido a partir del carrito y lo vacia (transaccional). Con <paramref name="idempotencyKey"/>,
    /// repetir la llamada devuelve el mismo pedido (<see cref="CheckoutResult.Replayed"/> = true).
    /// Dos checkouts simultaneos del mismo usuario: el segundo recibe <see cref="CheckoutInProgressException"/>.
    /// </summary>
    Task<CheckoutResult> CheckoutAsync(int userId, string? idempotencyKey, CancellationToken ct = default);

    Task<OrderDto?> GetByIdAsync(int orderId, OrderRequester requester, CancellationToken ct = default);
    Task<OrderPage> GetMyOrdersAsync(int userId, int page, int pageSize, CancellationToken ct = default);
    Task<OrderPage> GetAllOrdersAsync(OrderRequester requester, string? username, OrderStatus? status, int page, int pageSize, CancellationToken ct = default);

    /// <summary>
    /// Transicion de estado (U4). <paramref name="expectedVersion"/> = If-Match: si el pedido cambio
    /// desde que el cliente lo leyo, <see cref="OrderVersionMismatchException"/> (412).
    /// Cancelar devuelve el stock.
    /// </summary>
    Task<OrderDto> ChangeStatusAsync(int orderId, OrderStatus next, string? note, string? expectedVersion,
        OrderRequester requester, CancellationToken ct = default);

    Task<byte[]> GeneratePdfAsync(int orderId, OrderRequester requester, CancellationToken ct = default);
}

public class OrderNotFoundException : AppException
{
    public OrderNotFoundException(int id)
        : base("pedido_no_encontrado", ProblemKind.NotFound, $"Pedido {id} no encontrado") { }
}

public class EmptyCartException : AppException
{
    public EmptyCartException()
        : base("carrito_vacio", ProblemKind.Validation, "El carrito esta vacio") { }
}

/// <summary>
/// M8: el checkout señalaba falta de stock con InvalidOperationException generica y el controller
/// catcheaba TODA IOE como 409 stock_insuficiente. Excepcion dedicada + lista de productos afectados.
/// </summary>
public class CheckoutStockException : AppException
{
    public IReadOnlyList<string> Products { get; }

    public CheckoutStockException(IReadOnlyList<string> products)
        : base("stock_insuficiente", ProblemKind.Conflict, $"Stock insuficiente de: {string.Join(", ", products)}")
    {
        Products = products;
        Extensions = new Dictionary<string, object?> { ["products"] = products };
    }

    public override IReadOnlyDictionary<string, object?> Extensions { get; }
}

/// <summary>M1: el carrito contiene productos dados de baja del catalogo; no se pueden vender.</summary>
public class ProductsUnavailableException : AppException
{
    public IReadOnlyList<string> Products { get; }

    public ProductsUnavailableException(IReadOnlyList<string> products)
        : base("productos_no_disponibles", ProblemKind.Conflict, $"Estos productos ya no estan disponibles: {string.Join(", ", products)}")
    {
        Products = products;
        Extensions = new Dictionary<string, object?> { ["products"] = products };
    }

    public override IReadOnlyDictionary<string, object?> Extensions { get; }
}

/// <summary>A9: ya hay un checkout en curso para este usuario (doble click, dos pestañas).</summary>
public class CheckoutInProgressException : AppException
{
    public CheckoutInProgressException()
        : base("checkout_en_curso", ProblemKind.Conflict, "Ya hay una compra en proceso. Espera unos segundos y revisa tus pedidos.") { }
}

public class InvalidIdempotencyKeyException : AppException
{
    public InvalidIdempotencyKeyException()
        : base("idempotency_key_invalida", ProblemKind.Validation,
               "El header Idempotency-Key debe tener entre 8 y 64 caracteres (letras, numeros, guion o guion bajo)") { }
}

public class InvalidOrderTransitionException : AppException
{
    public InvalidOrderTransitionException(OrderStatus from, OrderStatus to)
        : base("transicion_invalida", ProblemKind.Conflict, $"Un pedido en estado {from} no puede pasar a {to}")
    {
        Extensions = new Dictionary<string, object?> { ["from"] = from.ToString(), ["to"] = to.ToString() };
    }

    public override IReadOnlyDictionary<string, object?> Extensions { get; }
}

public class OrderTransitionForbiddenException : AppException
{
    public OrderTransitionForbiddenException()
        : base("transicion_no_permitida", ProblemKind.Forbidden,
               "Solo podes cancelar tus pedidos mientras no esten pagados; el resto de los cambios los hace un administrador") { }
}

public class OrderVersionMismatchException : AppException
{
    public OrderVersionMismatchException()
        : base("version_desactualizada", ProblemKind.PreconditionFailed,
               "El pedido cambio desde que lo abriste. Recargalo y volve a intentar.") { }
}
