using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using VentaGamer.Application.Orders;
using VentaGamer.Domain.Entities;
using VentaGamer.Infrastructure.Maintenance;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Orders;

public class OrderService : IOrderService
{
    private readonly AppDbContext _db;
    private readonly OrderPdfGenerator _pdfGen;
    private readonly byte[] _hmacKey;

    public OrderService(AppDbContext db, OrderPdfGenerator pdfGen, IConfiguration config)
    {
        _db = db;
        _pdfGen = pdfGen;
        _hmacKey = RowIntegrity.ResolveKey(config);
    }

    public async Task<OrderDto> CheckoutAsync(int userId, CancellationToken ct = default)
    {
        // B5: marca temporal previa al primer intento. Si la execution strategy reintenta el bloque
        // porque se perdio el ACK de un commit que si llego al server, detectamos la orden ya creada
        // y la devolvemos en lugar de fallar con "carrito_vacio" (checkout idempotente ante retry).
        var startedAtUtc = DateTime.UtcNow.AddSeconds(-5);
        var attempt = 0;

        var strategy = _db.Database.CreateExecutionStrategy();
        var orderId = await strategy.ExecuteAsync(async () =>
        {
            attempt++;

            if (attempt > 1)
            {
                // El intento anterior dejo entidades trackeadas (order Added, items Deleted).
                // Sin limpiar, el retry reaplicaria ese estado sobre la nueva transaccion.
                _db.ChangeTracker.Clear();

                var alreadyPlaced = await FindOrderPlacedSinceAsync(userId, startedAtUtc, ct);
                if (alreadyPlaced is not null) return alreadyPlaced.Value;
            }

            await using var tx = await _db.Database.BeginTransactionAsync(ct);

            var cart = await _db.Carts.AsNoTracking().FirstOrDefaultAsync(c => c.UserId == userId, ct)
                       ?? throw new EmptyCartException();

            var items = await _db.CartItems
                .Where(i => i.CartId == cart.Id)
                .Include(i => i.Product)
                .ToListAsync(ct);

            if (items.Count == 0) throw new EmptyCartException();

            // M1: DeleteAsync es soft-delete (Deactivate). El checkout no chequeaba IsActive y vendia
            // productos dados de baja del catalogo con el precio que tenian.
            var unavailable = items
                .Where(i => !i.Product.IsActive)
                .Select(i => i.Product.Title)
                .ToList();

            if (unavailable.Count > 0) throw new ProductsUnavailableException(unavailable);

            // A1: descuento de stock atomico y condicional en lugar del read-check-write anterior.
            // El UPDATE ... WHERE Stock >= @qty toma lock exclusivo de la fila y re-evalua el predicado
            // DENTRO de la transaccion: si otro checkout ya consumio el stock afecta 0 filas y abortamos.
            // Se ordena por ProductId para que dos checkouts con productos en comun tomen los locks
            // siempre en el mismo orden (evita deadlocks).
            var shortages = new List<string>();

            foreach (var i in items.OrderBy(i => i.ProductId))
            {
                var productId = i.ProductId;
                var qty = i.Quantity;

                var affected = await _db.Products
                    .Where(p => p.Id == productId && p.IsActive && p.Stock >= qty)
                    .ExecuteUpdateAsync(s => s
                        .SetProperty(p => p.Stock, p => p.Stock - qty)
                        .SetProperty(p => p.UpdatedAtUtc, _ => DateTime.UtcNow), ct);

                if (affected == 0) shortages.Add(i.Product.Title);
            }

            // M8: excepcion dedicada en lugar de InvalidOperationException generica.
            if (shortages.Count > 0) throw new CheckoutStockException(shortages);

            var orderItems = items.Select(i =>
                new OrderItem(i.ProductId, i.Product.Title, i.Product.Price, i.Quantity)).ToList();

            var order = new Order(userId, orderItems);

            // B3: sello HMAC de los campos criticos, verificable despues por CheckIntegrityAsync.
            order.SealIntegrity(RowIntegrity.Compute(_hmacKey, order.IntegrityPayload()));

            _db.Orders.Add(order);
            _db.CartItems.RemoveRange(items);

            // ExecuteUpdate no pasa por el interceptor de bitacora (no toca el change tracker):
            // dejamos rastro explicito del movimiento de stock de la venta.
            _db.AuditLogs.Add(new AuditLog("Product", BuildStockTrace(items), userId));

            await _db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);

            return order.Id;
        });

        return await BuildDtoAsync(orderId, ct);
    }

    private async Task<int?> FindOrderPlacedSinceAsync(int userId, DateTime sinceUtc, CancellationToken ct)
        => await _db.Orders.AsNoTracking()
            .Where(o => o.UserId == userId && o.PlacedAtUtc >= sinceUtc)
            .OrderByDescending(o => o.PlacedAtUtc)
            .Select(o => (int?)o.Id)
            .FirstOrDefaultAsync(ct);

    private static string BuildStockTrace(IEnumerable<CartItem> items)
    {
        var detail = string.Join(", ", items.Select(i => $"#{i.ProductId} x{i.Quantity}"));
        var message = $"STOCK descontado por checkout: {detail}";
        // La columna Message admite 500 caracteres.
        return message.Length > 500 ? message[..500] : message;
    }

    public async Task<OrderDto?> GetByIdAsync(int orderId, int requesterUserId, bool includeOthers, CancellationToken ct = default)
    {
        var query = _db.Orders.AsNoTracking()
            .Include(o => o.Items)
            .Include(o => o.User)
            .Where(o => o.Id == orderId);

        if (!includeOthers) query = query.Where(o => o.UserId == requesterUserId);

        var order = await query.FirstOrDefaultAsync(ct);
        return order is null ? null : MapDto(order);
    }

    public async Task<IReadOnlyList<OrderDto>> GetMyOrdersAsync(int userId, CancellationToken ct = default)
    {
        var orders = await _db.Orders.AsNoTracking()
            .Where(o => o.UserId == userId)
            .Include(o => o.Items)
            .Include(o => o.User)
            .OrderByDescending(o => o.PlacedAtUtc)
            .ToListAsync(ct);

        return orders.Select(MapDto).ToList();
    }

    public async Task<IReadOnlyList<OrderDto>> GetAllOrdersAsync(string? username, CancellationToken ct = default)
    {
        var query = _db.Orders.AsNoTracking()
            .Include(o => o.Items)
            .Include(o => o.User)
            .AsQueryable();

        if (!string.IsNullOrWhiteSpace(username))
            query = query.Where(o => o.User != null && o.User.Username.Contains(username));

        var orders = await query.OrderByDescending(o => o.PlacedAtUtc).ToListAsync(ct);
        return orders.Select(MapDto).ToList();
    }

    public async Task<byte[]> GeneratePdfAsync(int orderId, int requesterUserId, bool includeOthers, CancellationToken ct = default)
    {
        var dto = await GetByIdAsync(orderId, requesterUserId, includeOthers, ct)
                  ?? throw new OrderNotFoundException(orderId);
        return _pdfGen.Generate(dto);
    }

    private async Task<OrderDto> BuildDtoAsync(int orderId, CancellationToken ct)
    {
        var order = await _db.Orders.AsNoTracking()
            .Include(o => o.Items)
            .Include(o => o.User)
            .FirstAsync(o => o.Id == orderId, ct);
        return MapDto(order);
    }

    private static OrderDto MapDto(Order o) =>
        new(
            o.Id,
            o.OrderNumber,
            o.PlacedAtUtc,
            o.Total,
            o.Items.Select(i => new OrderItemDto(i.ProductId, i.ProductTitle, i.UnitPrice, i.Quantity, i.LineTotal)).ToList(),
            o.User?.Username ?? "(desconocido)"
        );
}
