using Microsoft.EntityFrameworkCore;
using System.Data;
using Microsoft.Data.SqlClient;
using VentaGamer.Application.Carts;
using VentaGamer.Application.Common;
using VentaGamer.Domain.Entities;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Carts;

public class CartService : ICartService
{
    /// <summary>Cuanto espera una modificacion a que termine otra del mismo carrito.</summary>
    internal const int LockWaitMs = 5000;

    private readonly AppDbContext _db;

    public CartService(AppDbContext db) => _db = db;

    /// <summary>
    /// A9: todas las mutaciones del carrito de un usuario se serializan con un lock de aplicacion
    /// (el mismo que toma el checkout). Antes, dos "agregar" simultaneos del mismo producto leian
    /// "no esta", insertaban los dos y el segundo moria con 500 por el indice unico; o, si ya
    /// estaba, ambos leian 1 y guardaban 2 (se perdia una unidad).
    /// </summary>
    private async Task<T> InCartLockAsync<T>(int userId, Func<Task<T>> action, CancellationToken ct)
    {
        var strategy = _db.Database.CreateExecutionStrategy();
        return await strategy.ExecuteAsync(async () =>
        {
            _db.ChangeTracker.Clear();
            await using var tx = await _db.Database.BeginTransactionAsync(ct);
            if (!await CartLock.TryAcquireAsync(_db, userId, LockWaitMs, ct))
                throw new CartBusyException();
            var result = await action();
            await tx.CommitAsync(ct);
            return result;
        });
    }

    public async Task<CartDto> GetCurrentAsync(int userId, CancellationToken ct = default)
    {
        // C1: GET es seguro (RFC 9110): no crea el carrito. Sin carrito todavia -> uno vacio con Id 0.
        var cartId = await _db.Carts.AsNoTracking()
            .Where(c => c.UserId == userId)
            .Select(c => (int?)c.Id)
            .FirstOrDefaultAsync(ct);
        return cartId is { } id ? await BuildDtoAsync(id, ct) : new CartDto(0, [], 0m);
    }

    public Task<CartDto> AddItemAsync(int userId, AddItemRequest req, CancellationToken ct = default)
    {
        ValidateQuantity(req.Quantity);
        return InCartLockAsync(userId, () => AddItemLockedAsync(userId, req, ct), ct);
    }

    private async Task<CartDto> AddItemLockedAsync(int userId, AddItemRequest req, CancellationToken ct)
    {
        var product = await _db.Products.AsNoTracking().FirstOrDefaultAsync(p => p.Id == req.ProductId && p.IsActive, ct)
                      ?? throw new CartProductNotFoundException(req.ProductId);

        var cart = await GetOrCreateCartAsync(userId, ct);

        var existing = await _db.CartItems
            .FirstOrDefaultAsync(i => i.CartId == cart.Id && i.ProductId == req.ProductId, ct);

        // M2: '(existing?.Quantity ?? 0) + req.Quantity' desbordaba int y el chequeo de stock
        // pasaba con un newQty negativo. Se valida el tope ANTES de sumar, asi nunca desborda.
        var currentQty = existing?.Quantity ?? 0;
        if (req.Quantity > CartItem.MaxQuantity - currentQty)
            throw new RequestValidationException($"Cantidad maxima por producto: {CartItem.MaxQuantity}", "cantidad_maxima");

        var newQty = currentQty + req.Quantity;
        if (product.Stock < newQty) throw new InsufficientStockException(product.Title, product.Stock);

        if (existing is null)
            _db.CartItems.Add(new CartItem(cart.Id, req.ProductId, req.Quantity));
        else
            existing.IncreaseQuantity(req.Quantity);

        await _db.SaveChangesAsync(ct);
        return await BuildDtoAsync(cart.Id, ct);
    }

    public Task<CartDto> UpdateItemAsync(int userId, int cartItemId, UpdateItemRequest req, CancellationToken ct = default)
    {
        ValidateQuantity(req.Quantity);
        return InCartLockAsync(userId, () => UpdateItemLockedAsync(userId, cartItemId, req, ct), ct);
    }

    private async Task<CartDto> UpdateItemLockedAsync(int userId, int cartItemId, UpdateItemRequest req, CancellationToken ct)
    {
        var cart = await GetOrCreateCartAsync(userId, ct);
        var item = await _db.CartItems
            .Include(i => i.Product)
            .FirstOrDefaultAsync(i => i.Id == cartItemId && i.CartId == cart.Id, ct)
            ?? throw new CartItemNotFoundException();

        if (item.Product.Stock < req.Quantity) throw new InsufficientStockException(item.Product.Title, item.Product.Stock);

        item.SetQuantity(req.Quantity);
        await _db.SaveChangesAsync(ct);
        return await BuildDtoAsync(cart.Id, ct);
    }

    public Task<CartDto> RemoveItemAsync(int userId, int cartItemId, CancellationToken ct = default)
        => InCartLockAsync(userId, () => RemoveItemLockedAsync(userId, cartItemId, ct), ct);

    private async Task<CartDto> RemoveItemLockedAsync(int userId, int cartItemId, CancellationToken ct)
    {
        var cart = await GetOrCreateCartAsync(userId, ct);
        var item = await _db.CartItems.FirstOrDefaultAsync(i => i.Id == cartItemId && i.CartId == cart.Id, ct)
                   ?? throw new CartItemNotFoundException();

        _db.CartItems.Remove(item);
        await _db.SaveChangesAsync(ct);
        return await BuildDtoAsync(cart.Id, ct);
    }

    public Task ClearAsync(int userId, CancellationToken ct = default)
        => InCartLockAsync(userId, async () =>
        {
            // Vaciar un carrito que no existe no lo crea (antes si).
            return await _db.CartItems.Where(i => i.Cart.UserId == userId).ExecuteDeleteAsync(ct);
        }, ct);

    private static void ValidateQuantity(int quantity)
    {
        if (quantity is < 1 or > CartItem.MaxQuantity)
            throw new RequestValidationException($"La cantidad debe estar entre 1 y {CartItem.MaxQuantity}", "cantidad_invalida");
    }

    private async Task<Cart> GetOrCreateCartAsync(int userId, CancellationToken ct)
    {
        var cart = await _db.Carts.FirstOrDefaultAsync(c => c.UserId == userId, ct);
        if (cart is not null) return cart;

        cart = new Cart(userId);
        _db.Carts.Add(cart);

        try
        {
            await _db.SaveChangesAsync(ct);
            return cart;
        }
        catch (DbUpdateException)
        {
            // B2: dos "primer agregado al carrito" concurrentes del mismo usuario. El indice unico
            // Carts.UserId evita la duplicacion pero el segundo INSERT moria con 500. Se descarta
            // la entidad fallida (sigue en estado Added y se reintentaria en el proximo SaveChanges)
            // y se re-lee el carrito que gano la carrera.
            _db.Entry(cart).State = EntityState.Detached;

            var winner = await _db.Carts.FirstOrDefaultAsync(c => c.UserId == userId, ct);
            if (winner is null) throw; // no era la violacion de indice unico: que suba

            return winner;
        }
    }

    private async Task<CartDto> BuildDtoAsync(int cartId, CancellationToken ct)
    {
        var items = await _db.CartItems
            .AsNoTracking()
            .Where(i => i.CartId == cartId)
            .Include(i => i.Product)
            .OrderBy(i => i.Product.Title)
            .Select(i => new CartItemDto(
                i.Id,
                i.ProductId,
                i.Product.Title,
                i.Product.Category,
                i.Product.ImageUrl,
                i.Product.Price,
                i.Quantity,
                i.Product.Price * i.Quantity,
                // M1: el carrito seguia mostrando como normales los productos dados de baja.
                // Se marcan y el checkout los rechaza con el detalle de cuales son.
                i.Product.IsActive))
            .ToListAsync(ct);

        return new CartDto(cartId, items, items.Sum(i => i.LineTotal));
    }
}

/// <summary>Lock de aplicacion del carrito de un usuario (lo comparten el carrito y el checkout).</summary>
internal static class CartLock
{
    public static async Task<bool> TryAcquireAsync(AppDbContext db, int userId, int timeoutMs, CancellationToken ct)
    {
        var result = new SqlParameter("@result", SqlDbType.Int) { Direction = ParameterDirection.Output };
        await db.Database.ExecuteSqlRawAsync(
            "EXEC @result = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = @timeout",
            [result, new SqlParameter("@resource", $"vg:cart:{userId}"), new SqlParameter("@timeout", timeoutMs)], ct);
        return result.Value is int code && code >= 0;
    }
}
