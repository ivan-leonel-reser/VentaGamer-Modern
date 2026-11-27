using VentaGamer.Application.Common;
namespace VentaGamer.Application.Carts;

public interface ICartService
{
    Task<CartDto> GetCurrentAsync(int userId, CancellationToken ct = default);
    Task<CartDto> AddItemAsync(int userId, AddItemRequest request, CancellationToken ct = default);
    Task<CartDto> UpdateItemAsync(int userId, int cartItemId, UpdateItemRequest request, CancellationToken ct = default);
    Task<CartDto> RemoveItemAsync(int userId, int cartItemId, CancellationToken ct = default);
    Task ClearAsync(int userId, CancellationToken ct = default);
}

public class CartBusyException : AppException
{
    public CartBusyException()
        : base("carrito_ocupado", ProblemKind.Conflict, "El carrito se esta modificando desde otra pestaña. Proba de nuevo en un momento.") { }
}

public class CartProductNotFoundException : AppException
{
    public CartProductNotFoundException(int productId)
        : base("producto_no_disponible", ProblemKind.NotFound, $"El producto {productId} no existe o fue dado de baja") { }
}

public class CartItemNotFoundException : AppException
{
    public CartItemNotFoundException()
        : base("item_no_encontrado", ProblemKind.NotFound, "Item del carrito no encontrado") { }
}

public class InsufficientStockException : AppException
{
    public InsufficientStockException(string productTitle, int available)
        : base("stock_insuficiente", ProblemKind.Conflict, $"Stock insuficiente de '{productTitle}' (quedan {available})")
    {
        Extensions = new Dictionary<string, object?> { ["products"] = new[] { productTitle }, ["available"] = available };
    }

    public override IReadOnlyDictionary<string, object?> Extensions { get; }
}
