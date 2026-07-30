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

public class OrderNotFoundException : Exception
{
    public OrderNotFoundException(int id) : base($"Order {id} no encontrada") { }
}

public class EmptyCartException : Exception
{
    public EmptyCartException() : base("El carrito esta vacio") { }
}

/// <summary>
/// M8: el checkout señalaba falta de stock con InvalidOperationException generica y el controller
/// catcheaba TODA IOE como 409 stock_insuficiente. Excepcion dedicada + lista de productos afectados.
/// </summary>
public class CheckoutStockException : Exception
{
    public IReadOnlyList<string> Products { get; }

    public CheckoutStockException(IReadOnlyList<string> products)
        : base($"Stock insuficiente de: {string.Join(", ", products)}")
        => Products = products;
}

/// <summary>M1: el carrito contiene productos dados de baja del catalogo; no se pueden vender.</summary>
public class ProductsUnavailableException : Exception
{
    public IReadOnlyList<string> Products { get; }

    public ProductsUnavailableException(IReadOnlyList<string> products)
        : base($"Estos productos ya no estan disponibles: {string.Join(", ", products)}")
        => Products = products;
}
