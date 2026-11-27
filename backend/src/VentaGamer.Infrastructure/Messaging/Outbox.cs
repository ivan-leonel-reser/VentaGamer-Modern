using System.Runtime.CompilerServices;
using System.Threading.Channels;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using VentaGamer.Domain.Entities;

namespace VentaGamer.Infrastructure.Messaging;

/// <summary>Lo que recibe cada manejador: una copia inmutable del mensaje del outbox.</summary>
public record OutboxEnvelope(Guid Id, string Type, string Payload, DateTime OccurredAtUtc);

/// <summary>
/// Consumidor de eventos del outbox. La entrega es "al menos una vez": si un manejador falla, el
/// mensaje se reintenta con TODOS los manejadores, asi que cada uno tiene que ser idempotente
/// (usar <see cref="OutboxEnvelope.Id"/> para no repetir efectos).
/// </summary>
public interface IOutboxHandler
{
    string Name { get; }
    bool CanHandle(string type);
    Task HandleAsync(OutboxEnvelope message, CancellationToken ct);
}

/// <summary>
/// Despierta al despachador apenas se confirma una transaccion que agrego mensajes, en vez de
/// esperar al proximo tick del timer. Es solo una optimizacion de latencia: si se pierde la senal,
/// el timer igual los levanta.
/// </summary>
public sealed class OutboxSignal
{
    private readonly Channel<bool> _channel = Channel.CreateBounded<bool>(
        new BoundedChannelOptions(1) { FullMode = BoundedChannelFullMode.DropWrite });

    public void Notify() => _channel.Writer.TryWrite(true);

    public async Task WaitAsync(TimeSpan timeout, CancellationToken ct)
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(timeout);
        try { await _channel.Reader.ReadAsync(cts.Token); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { }
    }
}

/// <summary>
/// Detecta SaveChanges que agregan <see cref="OutboxMessage"/> y avisa al despachador cuando el
/// dato ya es visible: al terminar el SaveChanges si no habia transaccion explicita, o al
/// confirmarse la transaccion (antes del commit el despachador no lo veria y dormiria igual).
/// </summary>
public sealed class OutboxSignalInterceptor : SaveChangesInterceptor, IDbTransactionInterceptor
{
    private static readonly ConditionalWeakTable<DbContext, object> Pending = new();
    private static readonly object Marker = new();

    private readonly OutboxSignal _signal;

    public OutboxSignalInterceptor(OutboxSignal signal) => _signal = signal;

    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(DbContextEventData eventData,
        InterceptionResult<int> result, CancellationToken cancellationToken = default)
    {
        if (eventData.Context is { } ctx && ctx.ChangeTracker.Entries<OutboxMessage>().Any(e => e.State == EntityState.Added))
            Pending.AddOrUpdate(ctx, Marker);
        return base.SavingChangesAsync(eventData, result, cancellationToken);
    }

    public override ValueTask<int> SavedChangesAsync(SaveChangesCompletedEventData eventData, int result,
        CancellationToken cancellationToken = default)
    {
        if (eventData.Context is { } ctx && ctx.Database.CurrentTransaction is null && Pending.Remove(ctx))
            _signal.Notify();
        return base.SavedChangesAsync(eventData, result, cancellationToken);
    }

    public Task TransactionCommittedAsync(System.Data.Common.DbTransaction transaction, TransactionEndEventData eventData,
        CancellationToken cancellationToken = default)
    {
        if (eventData.Context is { } ctx && Pending.Remove(ctx)) _signal.Notify();
        return Task.CompletedTask;
    }

    public void TransactionCommitted(System.Data.Common.DbTransaction transaction, TransactionEndEventData eventData)
    {
        if (eventData.Context is { } ctx && Pending.Remove(ctx)) _signal.Notify();
    }

    public Task TransactionRolledBackAsync(System.Data.Common.DbTransaction transaction, TransactionEndEventData eventData,
        CancellationToken cancellationToken = default)
    {
        if (eventData.Context is { } ctx) Pending.Remove(ctx);
        return Task.CompletedTask;
    }

    public void TransactionRolledBack(System.Data.Common.DbTransaction transaction, TransactionEndEventData eventData)
    {
        if (eventData.Context is { } ctx) Pending.Remove(ctx);
    }
}
