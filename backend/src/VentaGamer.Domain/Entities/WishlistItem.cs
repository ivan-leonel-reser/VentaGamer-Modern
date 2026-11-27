using VentaGamer.Domain.Common;

namespace VentaGamer.Domain.Entities;

/// <summary>
/// Producto que el usuario sigue. Es la "memoria" del agente vigia (U6): guarda lo que el usuario
/// pidio vigilar (baja de precio, vuelta de stock, precio objetivo) y el ultimo estado que el
/// agente percibio, para reaccionar solo a CAMBIOS y no avisar dos veces lo mismo.
/// </summary>
public class WishlistItem : EntityBase
{
    public int UserId { get; private set; }
    public int ProductId { get; private set; }
    public Product Product { get; private set; } = default!;

    public bool NotifyPriceDrop { get; private set; }
    public bool NotifyBackInStock { get; private set; }

    /// <summary>Si se fija, el aviso de precio sale recien cuando el precio llega a este valor.</summary>
    public decimal? TargetPrice { get; private set; }

    /// <summary>Precio que el agente vio por ultima vez (arranca en el precio al agregarlo).</summary>
    public decimal LastSeenPrice { get; private set; }

    /// <summary>True si la ultima percepcion fue "sin stock": habilita el aviso de vuelta.</summary>
    public bool WasOutOfStock { get; private set; }

    private WishlistItem() { }

    public WishlistItem(int userId, int productId, decimal currentPrice, int currentStock)
    {
        UserId = userId;
        ProductId = productId;
        LastSeenPrice = currentPrice;
        WasOutOfStock = currentStock <= 0;
        NotifyPriceDrop = true;
        NotifyBackInStock = true;
    }

    public void Configure(bool notifyPriceDrop, bool notifyBackInStock, decimal? targetPrice)
    {
        if (targetPrice is <= 0) throw new ArgumentOutOfRangeException(nameof(targetPrice), "El precio objetivo tiene que ser mayor a 0");
        NotifyPriceDrop = notifyPriceDrop;
        NotifyBackInStock = notifyBackInStock;
        TargetPrice = targetPrice;
        UpdatedAtUtc = DateTime.UtcNow;
    }

    /// <summary>
    /// Percepcion de un precio nuevo. Devuelve true si corresponde avisar: bajo respecto de lo
    /// ultimo visto (al menos 1%) y, si hay objetivo, lo alcanzo. Siempre actualiza la memoria.
    /// </summary>
    public bool ObservePrice(decimal newPrice)
    {
        var previous = LastSeenPrice;
        LastSeenPrice = newPrice;
        UpdatedAtUtc = DateTime.UtcNow;
        if (!NotifyPriceDrop || newPrice >= previous) return false;
        if (TargetPrice is { } target) return newPrice <= target;
        return (previous - newPrice) / previous >= 0.01m;
    }

    /// <summary>Percepcion de stock. True solo en la transicion "sin stock" -> "hay stock".</summary>
    public bool ObserveStock(int stock)
    {
        var cameBack = WasOutOfStock && stock > 0;
        WasOutOfStock = stock <= 0;
        if (cameBack || stock <= 0) UpdatedAtUtc = DateTime.UtcNow;
        return cameBack && NotifyBackInStock;
    }
}
