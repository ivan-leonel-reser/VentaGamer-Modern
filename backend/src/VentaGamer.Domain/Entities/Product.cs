using VentaGamer.Domain.Common;

namespace VentaGamer.Domain.Entities;

public class Product : EntityBase
{
    public string Title { get; private set; } = default!;
    public string Category { get; private set; } = default!;
    public decimal Price { get; private set; }
    public int Stock { get; private set; }
    public string? ImageUrl { get; private set; }
    public bool IsActive { get; private set; } = true;

    /// <summary>
    /// Ficha tecnica opcional (1:1). Solo la tienen los productos que ademas son
    /// componentes de PC; el resto del catalogo la deja en null.
    /// </summary>
    public ProductSpec? Spec { get; private set; }

    private Product() { }

    public Product(string title, string category, decimal price, int stock = 0, string? imageUrl = null)
    {
        Validate(title, category, price);
        if (stock < 0) throw new ArgumentException("El stock no puede ser negativo", nameof(stock));

        Title = title.Trim();
        Category = category.Trim();
        Price = price;
        Stock = stock;
        ImageUrl = imageUrl;
    }

    public void Update(string title, string category, decimal price, string? imageUrl)
    {
        // A3: Update no validaba nada, asi que un PUT directo persistia precios negativos
        // o titulos en blanco. Ahora comparte las validaciones del constructor.
        Validate(title, category, price);

        Title = title.Trim();
        Category = category.Trim();
        Price = price;
        ImageUrl = imageUrl;
        UpdatedAtUtc = DateTime.UtcNow;
    }

    public void AdjustStock(int delta)
    {
        // M2: 'Stock + delta' sin proteccion desbordaba int y dejaba stock absurdo.
        // La suma se hace en long y recien despues se valida el rango.
        var newStock = (long)Stock + delta;
        if (newStock < 0) throw new InvalidOperationException("Stock insuficiente");
        if (newStock > int.MaxValue) throw new ArgumentOutOfRangeException(nameof(delta), "El stock resultante excede el maximo permitido");

        Stock = (int)newStock;
        UpdatedAtUtc = DateTime.UtcNow;
    }

    /// <summary>Invariantes compartidas por el constructor y por Update (A3).</summary>
    private static void Validate(string title, string category, decimal price)
    {
        if (string.IsNullOrWhiteSpace(title)) throw new ArgumentException("El titulo es obligatorio", nameof(title));
        if (string.IsNullOrWhiteSpace(category)) throw new ArgumentException("La categoria es obligatoria", nameof(category));
        if (price < 0) throw new ArgumentException("El precio no puede ser negativo", nameof(price));
    }

    public void Deactivate() { IsActive = false; UpdatedAtUtc = DateTime.UtcNow; }
    public void Activate() { IsActive = true; UpdatedAtUtc = DateTime.UtcNow; }
}
