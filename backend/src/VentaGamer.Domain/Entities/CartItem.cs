using VentaGamer.Domain.Common;

namespace VentaGamer.Domain.Entities;

public class CartItem : EntityBase
{
    /// <summary>Tope de unidades por linea de carrito (M2: evita el overflow de int).</summary>
    public const int MaxQuantity = 1000;

    public int CartId { get; private set; }
    public Cart Cart { get; private set; } = default!;

    public int ProductId { get; private set; }
    public Product Product { get; private set; } = default!;

    public int Quantity { get; private set; }

    private CartItem() { }

    public CartItem(int cartId, int productId, int quantity)
    {
        ValidateQuantity(quantity);
        CartId = cartId;
        ProductId = productId;
        Quantity = quantity;
    }

    public void SetQuantity(int quantity)
    {
        ValidateQuantity(quantity);
        Quantity = quantity;
        UpdatedAtUtc = DateTime.UtcNow;
    }

    public void IncreaseQuantity(int delta)
    {
        if (delta < 1) throw new ArgumentException("delta >= 1", nameof(delta));

        // M2: 'Quantity + delta' desbordaba int y dejaba cantidades negativas persistidas.
        // Se compara antes de sumar, asi nunca se ejecuta la suma que desborda.
        if (delta > MaxQuantity - Quantity)
            throw new ArgumentException($"Cantidad maxima por producto: {MaxQuantity}", nameof(delta));

        Quantity += delta;
        UpdatedAtUtc = DateTime.UtcNow;
    }

    private static void ValidateQuantity(int quantity)
    {
        if (quantity < 1) throw new ArgumentException("Cantidad >= 1", nameof(quantity));
        if (quantity > MaxQuantity) throw new ArgumentException($"Cantidad maxima por producto: {MaxQuantity}", nameof(quantity));
    }
}
