using System.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Messaging;

/// <summary>
/// Publica los mensajes pendientes del outbox. Una sola instancia despacha a la vez aunque haya
/// varias replicas de la API (lock de aplicacion de SQL Server a nivel sesion): asi se respeta el
/// orden de llegada y no hay dos replicas mandando el mismo evento al mismo tiempo.
/// </summary>
public sealed partial class OutboxDispatcher : BackgroundService
{
    internal const int BatchSize = 50;
    private static readonly TimeSpan IdleInterval = TimeSpan.FromSeconds(5);

    private readonly IServiceScopeFactory _scopes;
    private readonly OutboxSignal _signal;
    private readonly ILogger<OutboxDispatcher> _log;

    public OutboxDispatcher(IServiceScopeFactory scopes, OutboxSignal signal, ILogger<OutboxDispatcher> log)
    {
        _scopes = scopes;
        _signal = signal;
        _log = log;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Darle tiempo al arranque (migraciones, seed) antes de la primera pasada.
        await _signal.WaitAsync(TimeSpan.FromSeconds(3), stoppingToken);
        while (!stoppingToken.IsCancellationRequested)
        {
            var processed = 0;
            try
            {
                processed = await DispatchOnceAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                LogCycleFailed(ex);
            }
            // Si se lleno el lote probablemente hay mas: seguir sin esperar.
            if (processed < BatchSize)
                await _signal.WaitAsync(IdleInterval, stoppingToken);
        }
    }

    /// <summary>Una pasada: devuelve cuantos mensajes proceso (bien o con error).</summary>
    internal async Task<int> DispatchOnceAsync(CancellationToken ct)
    {
        await using var scope = _scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var handlers = scope.ServiceProvider.GetServices<IOutboxHandler>().ToList();

        await db.Database.OpenConnectionAsync(ct);
        try
        {
            if (!await TryLockAsync(db, ct)) return 0;

            var now = DateTime.UtcNow;
            var batch = await db.OutboxMessages
                .Where(m => m.ProcessedAtUtc == null && m.NextAttemptAtUtc != null && m.NextAttemptAtUtc <= now)
                .OrderBy(m => m.OccurredAtUtc)
                .Take(BatchSize)
                .ToListAsync(ct);

            foreach (var message in batch)
            {
                var envelope = new OutboxEnvelope(message.Id, message.Type, message.Payload, message.OccurredAtUtc);
                try
                {
                    foreach (var handler in handlers.Where(h => h.CanHandle(message.Type)))
                        await handler.HandleAsync(envelope, ct);
                    message.MarkProcessed(DateTime.UtcNow);
                }
                catch (Exception ex) when (ex is not OperationCanceledException || !ct.IsCancellationRequested)
                {
                    // Lo que un manejador dejo a medio guardar no se mezcla con el estado del mensaje
                    // (los manejadores que escriben en la BD guardan ellos mismos y son idempotentes).
                    foreach (var entry in db.ChangeTracker.Entries()
                                 .Where(e => !ReferenceEquals(e.Entity, message) && e.State != EntityState.Unchanged).ToList())
                        entry.State = EntityState.Detached;
                    // Se guarda el tipo de error, no el mensaje: puede traer datos internos.
                    message.MarkFailed(DateTime.UtcNow, ex.GetType().Name);
                    LogMessageFailed(ex, message.Id, message.Type, message.Attempts);
                }
                await db.SaveChangesAsync(ct);
            }
            return batch.Count;
        }
        finally
        {
            await ReleaseLockAsync(db);
            await db.Database.CloseConnectionAsync();
        }
    }

    private static async Task<bool> TryLockAsync(AppDbContext db, CancellationToken ct)
    {
        var result = new SqlParameter("@r", SqlDbType.Int) { Direction = ParameterDirection.Output };
        await db.Database.ExecuteSqlRawAsync(
            "EXEC @r = sp_getapplock @Resource = 'vg:outbox-dispatcher', @LockMode = 'Exclusive', @LockOwner = 'Session', @LockTimeout = 0",
            [result], ct);
        return result.Value is int code && code >= 0;
    }

    private static async Task ReleaseLockAsync(AppDbContext db)
    {
        try
        {
            await db.Database.ExecuteSqlRawAsync(
                "IF APPLOCK_MODE('public', 'vg:outbox-dispatcher', 'Session') <> 'NoLock' EXEC sp_releaseapplock @Resource = 'vg:outbox-dispatcher', @LockOwner = 'Session'");
        }
        catch (SqlException)
        {
            // Si la conexion se corto, el lock murio con ella.
        }
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "Fallo una pasada del despachador del outbox")]
    private partial void LogCycleFailed(Exception ex);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Outbox: fallo el mensaje {MessageId} ({Type}), intento {Attempt}")]
    private partial void LogMessageFailed(Exception ex, Guid messageId, string type, int attempt);
}
