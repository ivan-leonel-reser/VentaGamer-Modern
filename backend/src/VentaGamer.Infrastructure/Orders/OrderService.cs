using System.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using VentaGamer.Application.Orders;
using VentaGamer.Domain.Entities;
using VentaGamer.Domain.Enums;
using VentaGamer.Infrastructure.Carts;
using VentaGamer.Infrastructure.Maintenance;
using VentaGamer.Infrastructure.Messaging;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Orders;

public class OrderService : IOrderService
{
    public const int MaxPageSize = 100;

    private readonly AppDbContext _db;
    private readonly OrderPdfGenerator _pdfGen;
    private readonly RowIntegrityKeyRing _keys;
    private readonly ILogger<OrderService> _log;

    public OrderService(AppDbContext db, OrderPdfGenerator pdfGen, RowIntegrityKeyRing keys, ILogger<OrderService> log)
    {
        _db = db;
        _pdfGen = pdfGen;
        _keys = keys;
        _log = log;
    }

    // ================================================================== checkout

    public async Task<CheckoutResult> CheckoutAsync(int userId, string? idempotencyKey, CancellationToken ct = default)
    {
        var owner = new OrderRequester(userId, CanManage: false, CanReadAll: false);

        // A9: misma Idempotency-Key = misma compra. Se resuelve antes de tocar el carrito.
        if (idempotencyKey is not null && await FindByIdempotencyKeyAsync(userId, idempotencyKey, ct) is { } previous)
            return new CheckoutResult(await BuildDtoAsync(previous, owner, ct), Replayed: true);

        // B5: si la execution strategy reintenta porque se perdio el ACK de un commit que SI llego,
        // detectamos la orden ya creada y la devolvemos en lugar de fallar con "carrito_vacio".
        var startedAtUtc = DateTime.UtcNow.AddSeconds(-5);
        var attempt = 0;

        var strategy = _db.Database.CreateExecutionStrategy();
        var (orderId, replayed) = await strategy.ExecuteAsync(async () =>
        {
            attempt++;
            if (attempt > 1)
            {
                _db.ChangeTracker.Clear();
                var already = idempotencyKey is not null
                    ? await FindByIdempotencyKeyAsync(userId, idempotencyKey, ct)
                    : await FindOrderPlacedSinceAsync(userId, startedAtUtc, ct);
                if (already is not null) return (already.Value, true);
            }

            await using var tx = await _db.Database.BeginTransactionAsync(IsolationLevel.ReadCommitted, ct);

            // A9: un checkout por usuario a la vez. sp_getapplock con timeout 0: si otra request del
            // mismo usuario ya tiene el lock (doble click, dos pestañas), esta falla al instante con
            // 409 en vez de quedar esperando y terminar en "carrito_vacio" o en un pedido duplicado.
            // El lock es de la transaccion: se libera solo en el commit o el rollback.
            if (!await TryAcquireCheckoutLockAsync(userId, ct))
                throw new CheckoutInProgressException();
            // Y el del carrito: un "agregar" que llega en medio del checkout espera a que termine,
            // en vez de sumar una unidad a una fila que el checkout esta por borrar.
            if (!await CartLock.TryAcquireAsync(_db, userId, CartService.LockWaitMs, ct))
                throw new CheckoutInProgressException();

            // Dentro del lock: otra request con la misma clave pudo haber terminado recien.
            if (idempotencyKey is not null && await FindByIdempotencyKeyAsync(userId, idempotencyKey, ct) is { } justPlaced)
                return (justPlaced, true);

            var cart = await _db.Carts.AsNoTracking().FirstOrDefaultAsync(c => c.UserId == userId, ct)
                       ?? throw new EmptyCartException();

            var items = await _db.CartItems
                .Where(i => i.CartId == cart.Id)
                .Include(i => i.Product)
                .ToListAsync(ct);

            if (items.Count == 0) throw new EmptyCartException();

            // M1: DeleteAsync es soft-delete; no se venden productos dados de baja.
            var unavailable = items.Where(i => !i.Product.IsActive).Select(i => i.Product.Title).ToList();
            if (unavailable.Count > 0) throw new ProductsUnavailableException(unavailable);

            // A1: descuento de stock atomico y condicional (UPDATE ... WHERE Stock >= @qty) en orden
            // de ProductId, para que dos checkouts con productos en comun tomen los locks igual.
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
            if (shortages.Count > 0) throw new CheckoutStockException(shortages);

            var orderItems = items.Select(i => new OrderItem(i.ProductId, i.Product.Title, i.Product.Price, i.Quantity)).ToList();
            var order = new Order(userId, orderItems, idempotencyKey);

            // A6: sello v2 (cabecera + items + estado).
            order.SealIntegrity(_keys.Seal(order.IntegrityPayload(Order.CurrentHmacVersion)));

            _db.Orders.Add(order);
            _db.CartItems.RemoveRange(items);
            _db.AuditLogs.Add(new AuditLog("Product", StockTrace("STOCK descontado por checkout", items.Select(i => (i.ProductId, i.Quantity))), userId));
            await _db.SaveChangesAsync(ct);

            // U3 Outbox: los eventos se guardan en la misma transaccion que el pedido.
            _db.OutboxMessages.Add(IntegrationEvents.Message(IntegrationEvents.OrderPlaced,
                new IntegrationEvents.OrderPlacedV1(order.Id, order.OrderNumber, userId, order.Total, order.PlacedAtUtc,
                    orderItems.Select(i => new IntegrationEvents.OrderLine(i.ProductId, i.Quantity, i.UnitPrice)).ToList())));
            await AddStockChangedAsync(items.Select(i => i.ProductId), "checkout", ct);

            await _db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return (order.Id, false);
        });

        return new CheckoutResult(await BuildDtoAsync(orderId, owner, ct), replayed);
    }

    /// <summary>Evento con el stock nuevo de esos productos (lo consume el SignalR de stock en vivo).</summary>
    private async Task AddStockChangedAsync(IEnumerable<int> productIds, string reason, CancellationToken ct)
    {
        var ids = productIds.Distinct().ToList();
        var levels = await _db.Products.AsNoTracking()
            .Where(p => ids.Contains(p.Id))
            .Select(p => new IntegrationEvents.StockLevel(p.Id, p.Stock))
            .ToListAsync(ct);
        _db.OutboxMessages.Add(IntegrationEvents.Message(IntegrationEvents.StockChanged, new IntegrationEvents.StockChangedV1(levels, reason)));
    }

    private async Task<bool> TryAcquireCheckoutLockAsync(int userId, CancellationToken ct)
    {
        var result = new SqlParameter("@result", SqlDbType.Int) { Direction = ParameterDirection.Output };
        await _db.Database.ExecuteSqlRawAsync(
            "EXEC @result = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 0",
            [result, new SqlParameter("@resource", $"vg:checkout:{userId}")], ct);
        // 0 = concedido, 1 = concedido tras esperar; negativo = timeout/deadlock/error.
        return result.Value is int code && code >= 0;
    }

    private async Task<int?> FindByIdempotencyKeyAsync(int userId, string key, CancellationToken ct)
        => await _db.Orders.AsNoTracking()
            .Where(o => o.UserId == userId && o.IdempotencyKey == key)
            .Select(o => (int?)o.Id)
            .FirstOrDefaultAsync(ct);

    private async Task<int?> FindOrderPlacedSinceAsync(int userId, DateTime sinceUtc, CancellationToken ct)
        => await _db.Orders.AsNoTracking()
            .Where(o => o.UserId == userId && o.PlacedAtUtc >= sinceUtc)
            .OrderByDescending(o => o.PlacedAtUtc)
            .Select(o => (int?)o.Id)
            .FirstOrDefaultAsync(ct);

    private static string StockTrace(string prefix, IEnumerable<(int ProductId, int Quantity)> items)
    {
        var message = $"{prefix}: {string.Join(", ", items.Select(i => $"#{i.ProductId} x{i.Quantity}"))}";
        return message.Length > 500 ? message[..500] : message;
    }

    // ================================================================== estados (U4)

    public async Task<OrderDto> ChangeStatusAsync(int orderId, OrderStatus next, string? note, string? expectedVersion,
        OrderRequester requester, CancellationToken ct = default)
    {
        var strategy = _db.Database.CreateExecutionStrategy();
        var previous = await strategy.ExecuteAsync(async () =>
        {
            _db.ChangeTracker.Clear();
            await using var tx = await _db.Database.BeginTransactionAsync(ct);

            var order = await _db.Orders
                .Include(o => o.Items)
                .Include(o => o.StatusHistory)
                .FirstOrDefaultAsync(o => o.Id == orderId, ct);

            // El pedido de otro usuario no existe para quien no administra (no se filtra su existencia).
            if (order is null || (!requester.CanManage && order.UserId != requester.UserId))
                throw new OrderNotFoundException(orderId);

            if (expectedVersion is not null && expectedVersion != Convert.ToBase64String(order.RowVersion))
                throw new OrderVersionMismatchException();

            if (!order.CanTransitionTo(next))
                throw new InvalidOrderTransitionException(order.Status, next);

            // Sin orders.manage solo se puede cancelar lo propio mientras este recien hecho.
            if (!requester.CanManage && !(next == OrderStatus.Cancelled && order.Status == OrderStatus.Placed))
                throw new OrderTransitionForbiddenException();

            // Antes de volver a sellar, el sello actual tiene que ser valido: si no, cambiar el estado
            // "lavaria" una adulteracion (el pedido quedaria sellado de nuevo con los datos falsos).
            switch (_keys.Verify(order.IntegrityPayload(), order.RowHmac))
            {
                case RowSealStatus.Tampered:
                    throw new OrderIntegrityCompromisedException(orderId);
                case RowSealStatus.Missing:
                    _log.LogWarning("Pedido {OrderId} sin sello HMAC: se sella al cambiar de estado", orderId);
                    break;
            }

            var from = order.Status;
            order.TransitionTo(next, requester.UserId, note);

            if (next == OrderStatus.Cancelled)
            {
                // Cancelar devuelve el stock (incluso de productos dados de baja: el stock es fisico).
                foreach (var item in order.Items.OrderBy(i => i.ProductId))
                {
                    var productId = item.ProductId;
                    var qty = item.Quantity;
                    await _db.Products.Where(p => p.Id == productId)
                        .ExecuteUpdateAsync(s => s
                            .SetProperty(p => p.Stock, p => p.Stock + qty)
                            .SetProperty(p => p.UpdatedAtUtc, _ => DateTime.UtcNow), ct);
                }
                _db.AuditLogs.Add(new AuditLog("Product",
                    StockTrace($"STOCK devuelto por cancelacion de {order.OrderNumber}", order.Items.Select(i => (i.ProductId, i.Quantity))),
                    requester.UserId));
            }

            order.SealIntegrity(_keys.Seal(order.IntegrityPayload(Order.CurrentHmacVersion)), Order.CurrentHmacVersion);

            _db.OutboxMessages.Add(IntegrationEvents.Message(IntegrationEvents.OrderStatusChanged,
                new IntegrationEvents.OrderStatusChangedV1(order.Id, order.OrderNumber, order.UserId, from, next, DateTime.UtcNow)));
            if (next == OrderStatus.Cancelled)
                await AddStockChangedAsync(order.Items.Select(i => i.ProductId), "cancelacion", ct);

            // Concurrencia optimista: si otro cambio el pedido entre la lectura y este UPDATE, la
            // rowversion no coincide -> DbUpdateConcurrencyException -> 409 (manejador global).
            await _db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return from;
        });

        _log.LogInformation("Pedido {OrderId}: {From} -> {To} por el usuario {UserId}", orderId, previous, next, requester.UserId);
        return await BuildDtoAsync(orderId, requester, ct);
    }

    // ================================================================== consultas

    public async Task<OrderDto?> GetByIdAsync(int orderId, OrderRequester requester, CancellationToken ct = default)
    {
        var exists = await _db.Orders.AsNoTracking()
            .AnyAsync(o => o.Id == orderId && (requester.CanReadAll || requester.CanManage || o.UserId == requester.UserId), ct);
        return exists ? await BuildDtoAsync(orderId, requester, ct) : null;
    }

    public async Task<OrderPage> GetMyOrdersAsync(int userId, int page, int pageSize, CancellationToken ct = default)
    {
        var requester = new OrderRequester(userId, false, false);
        var query = _db.Orders.AsNoTracking().Where(o => o.UserId == userId);
        return await PageAsync(query, requester, page, pageSize, ct);
    }

    public async Task<OrderPage> GetAllOrdersAsync(OrderRequester requester, string? username, OrderStatus? status,
        int page, int pageSize, CancellationToken ct = default)
    {
        var query = _db.Orders.AsNoTracking().AsQueryable();
        if (!string.IsNullOrWhiteSpace(username))
            query = query.Where(o => o.User.Username.Contains(username));
        if (status is not null)
            query = query.Where(o => o.Status == status);
        return await PageAsync(query, requester, page, pageSize, ct);
    }

    public async Task<byte[]> GeneratePdfAsync(int orderId, OrderRequester requester, CancellationToken ct = default)
    {
        var dto = await GetByIdAsync(orderId, requester, ct) ?? throw new OrderNotFoundException(orderId);
        return _pdfGen.Generate(dto);
    }

    private async Task<OrderPage> PageAsync(IQueryable<Order> query, OrderRequester requester, int page, int pageSize, CancellationToken ct)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, MaxPageSize);

        var total = await query.CountAsync(ct);
        var orders = await query
            .Include(o => o.Items)
            .Include(o => o.User)
            .Include(o => o.StatusHistory)
            .OrderByDescending(o => o.PlacedAtUtc)
            .ThenByDescending(o => o.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .AsSplitQuery()
            .ToListAsync(ct);

        var names = await UsernamesAsync(orders.SelectMany(o => o.StatusHistory), ct);
        return new OrderPage(orders.Select(o => MapDto(o, requester, names)).ToList(), page, pageSize, total);
    }

    private async Task<OrderDto> BuildDtoAsync(int orderId, OrderRequester requester, CancellationToken ct)
    {
        var order = await _db.Orders.AsNoTracking()
            .Include(o => o.Items)
            .Include(o => o.User)
            .Include(o => o.StatusHistory)
            .AsSplitQuery()
            .FirstAsync(o => o.Id == orderId, ct);
        var names = await UsernamesAsync(order.StatusHistory, ct);
        return MapDto(order, requester, names);
    }

    private async Task<IReadOnlyDictionary<int, string>> UsernamesAsync(IEnumerable<OrderStatusChange> history, CancellationToken ct)
    {
        var ids = history.Where(h => h.ChangedByUserId is not null).Select(h => h.ChangedByUserId!.Value).Distinct().ToList();
        if (ids.Count == 0) return new Dictionary<int, string>();
        return await _db.Users.AsNoTracking().Where(u => ids.Contains(u.Id)).ToDictionaryAsync(u => u.Id, u => u.Username, ct);
    }

    internal static IReadOnlyList<OrderStatus> AllowedFor(Order o, OrderRequester requester)
    {
        if (requester.CanManage) return o.AllowedNextStatuses;
        return o.UserId == requester.UserId && o.Status == OrderStatus.Placed ? [OrderStatus.Cancelled] : [];
    }

    private static OrderDto MapDto(Order o, OrderRequester requester, IReadOnlyDictionary<int, string> names) =>
        new(
            o.Id,
            o.OrderNumber,
            o.PlacedAtUtc,
            o.Total,
            o.Items.OrderBy(i => i.ProductTitle)
                .Select(i => new OrderItemDto(i.ProductId, i.ProductTitle, i.UnitPrice, i.Quantity, i.LineTotal)).ToList(),
            o.User?.Username ?? "(desconocido)")
        {
            Status = o.Status,
            StatusHistory = o.StatusHistory.OrderBy(h => h.ChangedAtUtc).ThenBy(h => h.Id)
                .Select(h => new OrderStatusChangeDto(h.FromStatus, h.ToStatus, h.ChangedAtUtc,
                    h.ChangedByUserId is { } uid ? names.GetValueOrDefault(uid) : null, h.Note))
                .ToList(),
            AllowedTransitions = AllowedFor(o, requester),
            Version = Convert.ToBase64String(o.RowVersion),
        };
}

/// <summary>Pedido con sello HMAC invalido: no se le cambia el estado hasta revisarlo.</summary>
public class OrderIntegrityCompromisedException : Application.Common.AppException
{
    public OrderIntegrityCompromisedException(int orderId)
        : base("integridad_comprometida", Application.Common.ProblemKind.Conflict,
               $"El pedido {orderId} no pasa el chequeo de integridad: revisalo en Mantenimiento antes de cambiarle el estado") { }
}
