using VentaGamer.Domain.Common;

namespace VentaGamer.Domain.Entities;

/// <summary>Armado de PC guardado por el usuario para retomarlo o pasarlo al carrito despues.</summary>
public class SavedBuild : EntityBase
{
    public const int NameMaxLength = 80;
    public const int MaxUnits = 40;

    public int UserId { get; private set; }
    public string Name { get; private set; } = default!;

    private readonly List<SavedBuildItem> _items = new();
    public IReadOnlyCollection<SavedBuildItem> Items => _items;

    private SavedBuild() { }

    public SavedBuild(int userId, string name, IEnumerable<(int ProductId, int Quantity)> items)
    {
        UserId = userId;
        Rename(name);
        ReplaceItems(items);
    }

    public void Rename(string name)
    {
        if (string.IsNullOrWhiteSpace(name)) throw new ArgumentException("El armado necesita un nombre", nameof(name));
        var trimmed = name.Trim();
        Name = trimmed.Length > NameMaxLength ? trimmed[..NameMaxLength] : trimmed;
        UpdatedAtUtc = DateTime.UtcNow;
    }

    public void ReplaceItems(IEnumerable<(int ProductId, int Quantity)> items)
    {
        var grouped = items
            .Where(i => i.ProductId > 0 && i.Quantity > 0)
            .GroupBy(i => i.ProductId)
            .Select(g => (ProductId: g.Key, Quantity: g.Sum(x => x.Quantity)))
            .ToList();
        if (grouped.Count == 0) throw new ArgumentException("El armado no tiene componentes", nameof(items));
        if (grouped.Sum(i => i.Quantity) > MaxUnits) throw new ArgumentException($"Un armado puede tener hasta {MaxUnits} unidades", nameof(items));

        _items.Clear();
        _items.AddRange(grouped.Select(i => new SavedBuildItem(i.ProductId, i.Quantity)));
        UpdatedAtUtc = DateTime.UtcNow;
    }
}

public class SavedBuildItem
{
    public int Id { get; private set; }
    public int SavedBuildId { get; private set; }
    public int ProductId { get; private set; }
    public Product Product { get; private set; } = default!;
    public int Quantity { get; private set; }

    private SavedBuildItem() { }

    internal SavedBuildItem(int productId, int quantity)
    {
        ProductId = productId;
        Quantity = quantity;
    }
}
