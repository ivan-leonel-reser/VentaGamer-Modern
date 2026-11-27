using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using VentaGamer.Application.Ai;
using VentaGamer.Application.Carts;
using VentaGamer.Application.Common;
using VentaGamer.Application.Notifications;
using VentaGamer.Domain.Entities;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Ai;

public sealed class AiActionService : IAiActionService
{
    public const string KindCartAdd = "cart.add";
    public const int MaxPendingPerUser = 5;

    private sealed record CartAddPayload(int ProductId, int Quantity);

    private readonly AppDbContext _db;
    private readonly ICartService _cart;
    private readonly IRealtimeNotifier _realtime;
    private readonly TimeProvider _clock;

    public AiActionService(AppDbContext db, ICartService cart, IRealtimeNotifier realtime, TimeProvider? clock = null)
    {
        _db = db;
        _cart = cart;
        _realtime = realtime;
        _clock = clock ?? TimeProvider.System;
    }

    private DateTime Now => _clock.GetUtcNow().UtcDateTime;

    public async Task<AiActionDto> ProposeAddToCartAsync(int userId, int productId, int quantity, CancellationToken ct = default)
    {
        if (quantity is < 1 or > 10)
            throw new RequestValidationException("La cantidad tiene que estar entre 1 y 10", "cantidad_invalida");

        var product = await _db.Products.AsNoTracking()
            .Where(p => p.Id == productId && p.IsActive)
            .Select(p => new { p.Id, p.Title, p.Price, p.Stock })
            .FirstOrDefaultAsync(ct)
            ?? throw new CartProductNotFoundException(productId);
        if (product.Stock < quantity)
            throw new RequestValidationException($"Solo hay {product.Stock} unidad(es) de {product.Title}", "stock_insuficiente");

        await ExpireStaleAsync(userId, ct);
        var pending = await _db.AiPendingActions.CountAsync(a => a.UserId == userId && a.Status == AiActionStatus.Pending, ct);
        if (pending >= MaxPendingPerUser)
            throw new RequestValidationException("Hay demasiadas propuestas sin responder: confirma o rechaza las que estan en pantalla", "demasiadas_propuestas");

        // El resumen lo arma el SERVIDOR con datos de la BD, no el texto del modelo.
        var summary = string.Create(CultureInfo.InvariantCulture,
            $"Agregar {quantity} x {product.Title} al carrito (US$ {product.Price:N2} c/u, US$ {product.Price * quantity:N2} en total)");
        var action = new AiPendingAction(userId, KindCartAdd,
            JsonSerializer.Serialize(new CartAddPayload(product.Id, quantity)), summary, Now);
        _db.AiPendingActions.Add(action);
        await _db.SaveChangesAsync(ct);

        var dto = ToDto(action);
        await _realtime.AiActionProposedAsync(userId, dto, ct);
        return dto;
    }

    public async Task<IReadOnlyList<AiActionDto>> GetPendingAsync(int userId, CancellationToken ct = default)
    {
        await ExpireStaleAsync(userId, ct);
        var rows = await _db.AiPendingActions.AsNoTracking()
            .Where(a => a.UserId == userId && a.Status == AiActionStatus.Pending)
            .OrderBy(a => a.CreatedAtUtc)
            .ToListAsync(ct);
        return rows.Select(ToDto).ToList();
    }

    public async Task<AiActionResult> ConfirmAsync(int userId, Guid actionId, CancellationToken ct = default)
    {
        var now = Now;
        // Reclamo atomico: dos clicks (o dos pestañas) no ejecutan la accion dos veces.
        var claimed = await _db.AiPendingActions
            .Where(a => a.Id == actionId && a.UserId == userId && a.Status == AiActionStatus.Pending && a.ExpiresAtUtc > now)
            .ExecuteUpdateAsync(s => s
                .SetProperty(a => a.Status, AiActionStatus.Confirmed)
                .SetProperty(a => a.ResolvedAtUtc, now), ct);
        if (claimed == 0) throw await NotPendingAsync(userId, actionId, ct);

        var action = await _db.AiPendingActions.FirstAsync(a => a.Id == actionId, ct);
        var payload = JsonSerializer.Deserialize<CartAddPayload>(action.PayloadJson)!;
        try
        {
            var cart = await _cart.AddItemAsync(userId, new AddItemRequest(payload.ProductId, payload.Quantity), ct);
            _db.AuditLogs.Add(new AuditLog("AiAction", $"CONFIRM {action.Kind} Id={action.Id}: {action.Summary}", userId));
            await _db.SaveChangesAsync(ct);
            return new AiActionResult(ToDto(action), cart);
        }
        catch (AppException ex)
        {
            action.MarkFailed(ex.Code, Now);
            await _db.SaveChangesAsync(CancellationToken.None);
            throw;
        }
    }

    public async Task<AiActionDto> RejectAsync(int userId, Guid actionId, CancellationToken ct = default)
    {
        var now = Now;
        var updated = await _db.AiPendingActions
            .Where(a => a.Id == actionId && a.UserId == userId && a.Status == AiActionStatus.Pending)
            .ExecuteUpdateAsync(s => s
                .SetProperty(a => a.Status, AiActionStatus.Rejected)
                .SetProperty(a => a.ResolvedAtUtc, now), ct);
        if (updated == 0) throw await NotPendingAsync(userId, actionId, ct);
        var action = await _db.AiPendingActions.AsNoTracking().FirstAsync(a => a.Id == actionId, ct);
        return ToDto(action);
    }

    private async Task<AppException> NotPendingAsync(int userId, Guid actionId, CancellationToken ct)
    {
        var action = await _db.AiPendingActions.AsNoTracking()
            .FirstOrDefaultAsync(a => a.Id == actionId && a.UserId == userId, ct);
        if (action is null) return new AiActionNotFoundException(actionId);
        if (action.Status == AiActionStatus.Pending)
        {
            await ExpireStaleAsync(userId, ct);
            return new AiActionNotPendingException(nameof(AiActionStatus.Expired));
        }
        return new AiActionNotPendingException(action.Status.ToString());
    }

    private Task<int> ExpireStaleAsync(int userId, CancellationToken ct)
    {
        var now = Now;
        return _db.AiPendingActions
            .Where(a => a.UserId == userId && a.Status == AiActionStatus.Pending && a.ExpiresAtUtc <= now)
            .ExecuteUpdateAsync(s => s
                .SetProperty(a => a.Status, AiActionStatus.Expired)
                .SetProperty(a => a.ResolvedAtUtc, now), ct);
    }

    private static AiActionDto ToDto(AiPendingAction a)
    {
        CartAddPayload? p = a.Kind == KindCartAdd ? JsonSerializer.Deserialize<CartAddPayload>(a.PayloadJson) : null;
        return new AiActionDto(a.Id, a.Kind, a.Summary, a.Status.ToString(), a.CreatedAtUtc, a.ExpiresAtUtc,
            p?.ProductId, p?.Quantity, a.FailureCode);
    }
}
