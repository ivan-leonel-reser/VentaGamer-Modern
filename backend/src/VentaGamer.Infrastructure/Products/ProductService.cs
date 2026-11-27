using Microsoft.EntityFrameworkCore;
using VentaGamer.Application.Products;
using VentaGamer.Domain.Entities;
using VentaGamer.Infrastructure.Compatibility;
using VentaGamer.Domain.Enums;
using VentaGamer.Infrastructure.Messaging;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Products;

public class ProductService : IProductService
{
    private readonly AppDbContext _db;

    public ProductService(AppDbContext db) => _db = db;

    public async Task<PaginatedResult<ProductDto>> GetPaginatedAsync(int page, int pageSize, string? search, string? category, CancellationToken ct = default)
    {
        if (page < 1) page = 1;
        if (pageSize < 1) pageSize = 16;
        if (pageSize > 100) pageSize = 100;

        var query = _db.Products.AsNoTracking().Where(p => p.IsActive);

        if (!string.IsNullOrWhiteSpace(search))
            query = query.Where(p => p.Title.Contains(search));

        if (!string.IsNullOrWhiteSpace(category))
            query = query.Where(p => p.Category == category);

        var totalItems = await query.CountAsync(ct);

        // Se materializa en vez de proyectar: los chips de la ficha se calculan en C#
        // (no son traducibles a SQL). Son pageSize filas, el costo es despreciable.
        var rows = await query
            .Include(p => p.Spec)
            .OrderBy(p => p.Title)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);

        var items = rows.Select(Map).ToList();

        var totalPages = (int)Math.Ceiling(totalItems / (double)pageSize);
        return new PaginatedResult<ProductDto>(items, page, pageSize, totalItems, totalPages);
    }

    public async Task<ProductDto?> GetByIdAsync(int id, bool includeInactive = false, CancellationToken ct = default)
    {
        // Hallazgo B-2 (seguridad): el detalle no filtraba IsActive, asi que un anonimo enumerando
        // IDs veia precio y stock de todo el catalogo dado de baja. Solo products.write lo ve.
        var query = _db.Products.AsNoTracking().Include(p => p.Spec).Where(p => p.Id == id);
        if (!includeInactive) query = query.Where(p => p.IsActive);

        var product = await query.FirstOrDefaultAsync(ct);
        return product is null ? null : Map(product);
    }

    public async Task<ProductDto> CreateAsync(ProductCreateRequest req, CancellationToken ct = default)
    {
        var product = new Product(req.Title, req.Category, req.Price, req.Stock, req.ImageUrl);
        _db.Products.Add(product);
        await _db.SaveChangesAsync(ct);
        return Map(product);
    }

    public async Task<ProductDto> UpdateAsync(int id, ProductUpdateRequest req, CancellationToken ct = default)
    {
        var product = await _db.Products.FirstOrDefaultAsync(p => p.Id == id, ct)
                      ?? throw new ProductNotFoundException(id);

        var oldPrice = product.Price;
        product.Update(req.Title, req.Category, req.Price, req.ImageUrl);
        if (product.Price != oldPrice)
        {
            // Evento en la misma transaccion que el cambio (outbox): lo consume el agente vigia.
            _db.OutboxMessages.Add(IntegrationEvents.Message(IntegrationEvents.PriceChanged,
                new IntegrationEvents.PriceChangedV1(product.Id, oldPrice, product.Price)));
        }
        await _db.SaveChangesAsync(ct);
        return Map(product);
    }

    public async Task DeleteAsync(int id, CancellationToken ct = default)
    {
        var product = await _db.Products.FirstOrDefaultAsync(p => p.Id == id, ct)
                      ?? throw new ProductNotFoundException(id);

        product.Deactivate();
        await _db.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<string>> GetCategoriesAsync(CancellationToken ct = default)
    {
        return await _db.Products.AsNoTracking()
            .Where(p => p.IsActive)
            .Select(p => p.Category)
            .Distinct()
            .OrderBy(c => c)
            .ToListAsync(ct);
    }

    public async Task<BoughtTogetherResult> GetBoughtTogetherAsync(int productId, int take, CancellationToken ct = default)
    {
        take = Math.Clamp(take, 1, 12);
        if (!await _db.Products.AnyAsync(p => p.Id == productId && p.IsActive, ct))
            throw new ProductNotFoundException(productId);

        // Pedidos validos que contienen el producto (un cancelado no es evidencia de interes conjunto).
        var orderIds = _db.OrderItems
            .Where(i => i.ProductId == productId && i.Order.Status != OrderStatus.Cancelled)
            .Select(i => i.OrderId)
            .Distinct();
        var basedOn = await orderIds.CountAsync(ct);
        if (basedOn == 0) return new BoughtTogetherResult(productId, 0, []);

        var ranked = await _db.OrderItems
            .Where(i => orderIds.Contains(i.OrderId) && i.ProductId != productId
                        && i.Product.IsActive && i.Product.Stock > 0)
            .GroupBy(i => i.ProductId)
            .Select(g => new { ProductId = g.Key, Shared = g.Select(x => x.OrderId).Distinct().Count() })
            .OrderByDescending(x => x.Shared).ThenBy(x => x.ProductId)
            .Take(take)
            .ToListAsync(ct);

        var ids = ranked.Select(r => r.ProductId).ToList();
        var products = await _db.Products.AsNoTracking().Include(p => p.Spec)
            .Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id, ct);

        var items = ranked
            .Where(r => products.ContainsKey(r.ProductId))
            .Select(r => new BoughtTogetherItemDto(Map(products[r.ProductId]), r.Shared,
                Math.Round(r.Shared / (decimal)basedOn, 3)))
            .ToList();
        return new BoughtTogetherResult(productId, basedOn, items);
    }

    /// <summary>La ficha solo viaja si esta cargada (Include); Create/Update no la tocan.</summary>
    private static ProductDto Map(Product p) =>
        new(p.Id, p.Title, p.Category, p.Price, p.Stock, p.ImageUrl, p.IsActive,
            p.Spec is null ? null : SpecMapper.ToDto(SpecMapper.ToSnapshot(p.Spec)));
}
