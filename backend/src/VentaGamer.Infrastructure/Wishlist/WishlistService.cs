using Microsoft.EntityFrameworkCore;
using VentaGamer.Application.Carts;
using VentaGamer.Application.Common;
using VentaGamer.Application.Compatibility;
using VentaGamer.Application.Wishlist;
using VentaGamer.Domain.Entities;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Wishlist;

public class WishlistService : IWishlistService
{
    public const int MaxItems = 100;

    private readonly AppDbContext _db;

    public WishlistService(AppDbContext db) => _db = db;

    public async Task<IReadOnlyList<WishlistItemDto>> GetAsync(int userId, CancellationToken ct = default)
        => await _db.WishlistItems.AsNoTracking()
            .Where(w => w.UserId == userId)
            .OrderByDescending(w => w.CreatedAtUtc)
            .Select(w => new WishlistItemDto(w.ProductId, w.Product.Title, w.Product.Category, w.Product.ImageUrl,
                w.Product.Price, w.Product.Stock, w.Product.IsActive, w.NotifyPriceDrop, w.NotifyBackInStock,
                w.TargetPrice, w.CreatedAtUtc))
            .ToListAsync(ct);

    public async Task<(WishlistItemDto Item, bool Created)> UpsertAsync(int userId, int productId, UpsertWishlistRequest request,
        CancellationToken ct = default)
    {
        var product = await _db.Products.AsNoTracking().FirstOrDefaultAsync(p => p.Id == productId && p.IsActive, ct)
                      ?? throw new WishlistProductNotFoundException(productId);

        var item = await _db.WishlistItems.FirstOrDefaultAsync(w => w.UserId == userId && w.ProductId == productId, ct);
        var created = item is null;
        if (item is null)
        {
            if (await _db.WishlistItems.CountAsync(w => w.UserId == userId, ct) >= MaxItems)
                throw new RequestValidationException($"La lista de deseos admite hasta {MaxItems} productos", "lista_llena");
            item = new WishlistItem(userId, productId, product.Price, product.Stock);
            _db.WishlistItems.Add(item);
        }

        try
        {
            item.Configure(request.NotifyPriceDrop, request.NotifyBackInStock, request.TargetPrice);
            await _db.SaveChangesAsync(ct);
        }
        catch (ArgumentOutOfRangeException ex)
        {
            throw new RequestValidationException(ex.Message.Split(" (Parameter")[0], "precio_objetivo_invalido");
        }
        catch (DbUpdateException ex) when (ex.InnerException is Microsoft.Data.SqlClient.SqlException { Number: 2601 or 2627 })
        {
            // Dos PUT simultaneos del mismo producto: gano el otro; el resultado es el mismo.
            _db.ChangeTracker.Clear();
            created = false;
        }

        var dto = (await GetAsync(userId, ct)).First(w => w.ProductId == productId);
        return (dto, created);
    }

    public async Task RemoveAsync(int userId, int productId, CancellationToken ct = default)
        // DELETE idempotente: borrar algo que no estaba no es error.
        => await _db.WishlistItems.Where(w => w.UserId == userId && w.ProductId == productId).ExecuteDeleteAsync(ct);
}

public class SavedBuildService : ISavedBuildService
{
    public const int MaxBuildsPerUser = 30;

    private readonly AppDbContext _db;
    private readonly ICompatibilityService _compat;
    private readonly ICartService _cart;

    public SavedBuildService(AppDbContext db, ICompatibilityService compat, ICartService cart)
    {
        _db = db;
        _compat = compat;
        _cart = cart;
    }

    public async Task<IReadOnlyList<SavedBuildSummaryDto>> ListAsync(int userId, CancellationToken ct = default)
        => await _db.SavedBuilds.AsNoTracking()
            .Where(b => b.UserId == userId)
            .OrderByDescending(b => b.UpdatedAtUtc ?? b.CreatedAtUtc)
            .Select(b => new SavedBuildSummaryDto(b.Id, b.Name,
                b.Items.Sum(i => i.Quantity),
                b.Items.Sum(i => i.Product.Price * i.Quantity),
                b.UpdatedAtUtc ?? b.CreatedAtUtc))
            .ToListAsync(ct);

    public async Task<SavedBuildDto> GetAsync(int userId, int buildId, CancellationToken ct = default)
    {
        var build = await _db.SavedBuilds.AsNoTracking()
            .Include(b => b.Items).ThenInclude(i => i.Product)
            .FirstOrDefaultAsync(b => b.Id == buildId && b.UserId == userId, ct)
            ?? throw new SavedBuildNotFoundException(buildId);

        // Los precios y el chequeo son los de HOY: un armado guardado hace un mes puede haber
        // quedado incompatible (producto dado de baja) o mas caro.
        var units = build.Items.SelectMany(i => Enumerable.Repeat(i.ProductId, i.Quantity)).ToList();
        var check = await _compat.CheckAsync(units, ct);

        var items = build.Items.OrderBy(i => i.Product.Title)
            .Select(i => new SavedBuildItemDto(i.ProductId, i.Product.Title, i.Product.Category, i.Product.Price, i.Quantity,
                i.Product.Price * i.Quantity, i.Product.IsActive && i.Product.Stock >= i.Quantity))
            .ToList();
        return new SavedBuildDto(build.Id, build.Name, build.CreatedAtUtc, build.UpdatedAtUtc ?? build.CreatedAtUtc,
            items, items.Sum(i => i.LineTotal), check);
    }

    public async Task<SavedBuildDto> CreateAsync(int userId, SaveBuildRequest request, CancellationToken ct = default)
    {
        if (await _db.SavedBuilds.CountAsync(b => b.UserId == userId, ct) >= MaxBuildsPerUser)
            throw new TooManySavedBuildsException(MaxBuildsPerUser);

        var items = await ValidatedItemsAsync(request, ct);
        var build = Wrap(() => new SavedBuild(userId, request.Name, items));
        _db.SavedBuilds.Add(build);
        await _db.SaveChangesAsync(ct);
        return await GetAsync(userId, build.Id, ct);
    }

    public async Task<SavedBuildDto> UpdateAsync(int userId, int buildId, SaveBuildRequest request, CancellationToken ct = default)
    {
        var build = await _db.SavedBuilds.Include(b => b.Items)
            .FirstOrDefaultAsync(b => b.Id == buildId && b.UserId == userId, ct)
            ?? throw new SavedBuildNotFoundException(buildId);

        var items = await ValidatedItemsAsync(request, ct);
        Wrap(() => { build.Rename(request.Name); build.ReplaceItems(items); return build; });
        await _db.SaveChangesAsync(ct);
        return await GetAsync(userId, build.Id, ct);
    }

    public async Task DeleteAsync(int userId, int buildId, CancellationToken ct = default)
    {
        var deleted = await _db.SavedBuilds.Where(b => b.Id == buildId && b.UserId == userId).ExecuteDeleteAsync(ct);
        if (deleted == 0) throw new SavedBuildNotFoundException(buildId);
    }

    public async Task<BuildToCartResult> AddToCartAsync(int userId, int buildId, CancellationToken ct = default)
    {
        var build = await _db.SavedBuilds.AsNoTracking().Include(b => b.Items)
            .FirstOrDefaultAsync(b => b.Id == buildId && b.UserId == userId, ct)
            ?? throw new SavedBuildNotFoundException(buildId);

        var added = new List<int>();
        var failed = new List<BuildToCartFailure>();
        foreach (var item in build.Items.OrderBy(i => i.ProductId))
        {
            try
            {
                await _cart.AddItemAsync(userId, new AddItemRequest(item.ProductId, item.Quantity), ct);
                added.Add(item.ProductId);
            }
            catch (AppException ex) when (ex.Kind is not ProblemKind.ServiceUnavailable)
            {
                failed.Add(new BuildToCartFailure(item.ProductId, ex.Code, ex.Message));
            }
        }
        return new BuildToCartResult(await _cart.GetCurrentAsync(userId, ct), added, failed);
    }

    private async Task<List<(int ProductId, int Quantity)>> ValidatedItemsAsync(SaveBuildRequest request, CancellationToken ct)
    {
        var ids = request.Items.Select(i => i.ProductId).Distinct().ToList();
        var existing = await _db.Products.AsNoTracking().Where(p => ids.Contains(p.Id) && p.IsActive).Select(p => p.Id).ToListAsync(ct);
        var missing = ids.Except(existing).ToList();
        if (missing.Count > 0)
            throw new RequestValidationException($"Productos inexistentes o dados de baja: {string.Join(", ", missing)}", "productos_invalidos");
        return request.Items.Select(i => (i.ProductId, i.Quantity)).ToList();
    }

    private static T Wrap<T>(Func<T> action)
    {
        try { return action(); }
        catch (ArgumentException ex) { throw new RequestValidationException(ex.Message.Split(" (Parameter")[0], "armado_invalido"); }
    }
}
