using System.Threading.Channels;
using VentaGamer.Application.Ai;
using VentaGamer.Application.Notifications;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Api.Integration;

/// <summary>
/// Difusor en memoria de los cambios de stock para el stream gRPC <c>WatchStock</c>.
/// Cada suscriptor tiene su propio <see cref="Channel{T}"/> acotado: si un cliente lento no
/// consume, se descartan sus mensajes mas viejos en vez de frenar al outbox o a los demas.
/// Es por proceso (igual que SignalR sin backplane): con varias replicas haria falta RabbitMQ.
/// </summary>
public sealed class StockFeed
{
    /// <summary>Tope de streams abiertos a la vez: un stream es una conexion larga por cliente.</summary>
    public const int MaxSubscribers = 200;

    private const int BufferPerSubscriber = 256;

    private readonly Lock _gate = new();
    private readonly List<Channel<StockLevelDto>> _subscribers = [];

    public int SubscriberCount
    {
        get { lock (_gate) return _subscribers.Count; }
    }

    /// <summary>Alta de un suscriptor. Devuelve null si ya se llego al tope.</summary>
    public Subscription? TrySubscribe()
    {
        var channel = Channel.CreateBounded<StockLevelDto>(new BoundedChannelOptions(BufferPerSubscriber)
        {
            FullMode = BoundedChannelFullMode.DropOldest,
            SingleReader = true,
            SingleWriter = false,
        });

        lock (_gate)
        {
            if (_subscribers.Count >= MaxSubscribers) return null;
            _subscribers.Add(channel);
        }

        return new Subscription(this, channel);
    }

    public void Publish(IReadOnlyList<StockLevelDto> levels)
    {
        Channel<StockLevelDto>[] snapshot;
        lock (_gate) snapshot = [.. _subscribers];

        foreach (var channel in snapshot)
            foreach (var level in levels)
                channel.Writer.TryWrite(level);
    }

    private void Remove(Channel<StockLevelDto> channel)
    {
        lock (_gate) _subscribers.Remove(channel);
        channel.Writer.TryComplete();
    }

    public sealed class Subscription : IDisposable
    {
        private readonly StockFeed _owner;
        private readonly Channel<StockLevelDto> _channel;

        internal Subscription(StockFeed owner, Channel<StockLevelDto> channel)
        {
            _owner = owner;
            _channel = channel;
        }

        public ChannelReader<StockLevelDto> Reader => _channel.Reader;

        public void Dispose() => _owner.Remove(_channel);
    }
}

/// <summary>
/// Decorador del notificador en tiempo real: los cambios de stock siguen yendo a SignalR (el
/// catalogo del navegador) y ademas alimentan el <see cref="StockFeed"/> del stream gRPC.
/// El resto de los avisos pasa directo al notificador interno.
/// </summary>
public sealed class StockFeedRealtimeNotifier : IRealtimeNotifier
{
    private readonly IRealtimeNotifier _inner;
    private readonly StockFeed _feed;

    public StockFeedRealtimeNotifier(IRealtimeNotifier inner, StockFeed feed)
    {
        _inner = inner;
        _feed = feed;
    }

    public Task StockChangedAsync(IReadOnlyList<StockLevelDto> levels, CancellationToken ct = default)
    {
        _feed.Publish(levels);
        return _inner.StockChangedAsync(levels, ct);
    }

    public Task NotificationCreatedAsync(int userId, NotificationDto notification, CancellationToken ct = default)
        => _inner.NotificationCreatedAsync(userId, notification, ct);

    public Task OrderChangedAsync(int userId, int orderId, OrderStatus status, CancellationToken ct = default)
        => _inner.OrderChangedAsync(userId, orderId, status, ct);

    public Task AiActionProposedAsync(int userId, AiActionDto action, CancellationToken ct = default)
        => _inner.AiActionProposedAsync(userId, action, ct);
}
