using VentaGamer.Application.Common;
namespace VentaGamer.Application.Orders;

public interface IOrderService
{
    /// <summary>Crea una Order a partir del carrito actual y vacia el carrito (transaccional).</summary>
    Task<OrderDto> CheckoutAsync(int userId, CancellationToken ct = default);
    Task<OrderDto?> GetByIdAsync(int orderId, int requesterUserId, bool includeOthers, CancellationToken ct = default);
    Task<IReadOnlyList<OrderDto>> GetMyOrdersAsync(int userId, CancellationToken ct = default);
    Task<IReadOnlyList<OrderDto>> GetAllOrdersAsync(string? username, CancellationToken ct = default);
    Task<byte[]> GeneratePdfAsync(int orderId, int requesterUserId, bool includeOthers, CancellationToken ct = default);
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
