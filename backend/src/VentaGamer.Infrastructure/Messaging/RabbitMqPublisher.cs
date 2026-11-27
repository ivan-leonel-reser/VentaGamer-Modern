using System.Text;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using RabbitMQ.Client;

namespace VentaGamer.Infrastructure.Messaging;

public class RabbitMqOptions
{
    public const string SectionName = "RabbitMq";

    /// <summary>Apagado por defecto: sin broker, los eventos igual llegan a SignalR y a los avisos.</summary>
    public bool Enabled { get; set; }

    /// <summary>amqp://usuario:password@host:5672/vhost (en compose sale de RABBITMQ_PASSWORD).</summary>
    public string? Uri { get; set; }

    /// <summary>Exchange topic: la routing key es el tipo del evento (order.placed.v1, stock.changed.v1...).</summary>
    public string Exchange { get; set; } = "ventagamer.events";
}

/// <summary>
/// U3 — integracion orientada a mensajes: reenvia cada evento del outbox a un exchange topic de
/// RabbitMQ para que otros sistemas (facturacion, logistica, un data warehouse) se suscriban con
/// su propia cola sin que la tienda los conozca. Mensajes persistentes y con publisher confirms:
/// si el broker no confirma, el outbox lo reintenta.
/// </summary>
public sealed partial class RabbitMqPublisher : IOutboxHandler, IAsyncDisposable
{
    private readonly RabbitMqOptions _options;
    private readonly ILogger<RabbitMqPublisher> _log;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private IConnection? _connection;
    private IChannel? _channel;

    public RabbitMqPublisher(IOptions<RabbitMqOptions> options, ILogger<RabbitMqPublisher> log)
    {
        _options = options.Value;
        _log = log;
    }

    public string Name => "rabbitmq";

    public bool CanHandle(string type) => _options.Enabled && !string.IsNullOrWhiteSpace(_options.Uri);

    public async Task HandleAsync(OutboxEnvelope message, CancellationToken ct)
    {
        var channel = await GetChannelAsync(ct);
        var props = new BasicProperties
        {
            MessageId = message.Id.ToString(),
            Type = message.Type,
            ContentType = "application/json",
            ContentEncoding = "utf-8",
            DeliveryMode = DeliveryModes.Persistent,
            Timestamp = new AmqpTimestamp(new DateTimeOffset(message.OccurredAtUtc, TimeSpan.Zero).ToUnixTimeSeconds()),
        };
        // Con el tracking de confirms activado, BasicPublishAsync espera el ack del broker y tira si hay nack.
        await channel.BasicPublishAsync(_options.Exchange, message.Type, mandatory: false, props,
            Encoding.UTF8.GetBytes(message.Payload), ct);
    }

    private async Task<IChannel> GetChannelAsync(CancellationToken ct)
    {
        if (_channel is { IsOpen: true }) return _channel;
        await _gate.WaitAsync(ct);
        try
        {
            if (_channel is { IsOpen: true }) return _channel;
            await DisposeConnectionAsync();

            var factory = new ConnectionFactory
            {
                Uri = new Uri(_options.Uri!),
                ClientProvidedName = "ventagamer-api",
                AutomaticRecoveryEnabled = true,
            };
            _connection = await factory.CreateConnectionAsync(ct);
            _channel = await _connection.CreateChannelAsync(
                new CreateChannelOptions(publisherConfirmationsEnabled: true, publisherConfirmationTrackingEnabled: true), ct);
            await _channel.ExchangeDeclareAsync(_options.Exchange, ExchangeType.Topic, durable: true, autoDelete: false,
                cancellationToken: ct);
            LogConnected(_options.Exchange);
            return _channel;
        }
        finally
        {
            _gate.Release();
        }
    }

    private async Task DisposeConnectionAsync()
    {
        if (_channel is not null) { await _channel.DisposeAsync(); _channel = null; }
        if (_connection is not null) { await _connection.DisposeAsync(); _connection = null; }
    }

    public async ValueTask DisposeAsync()
    {
        await DisposeConnectionAsync();
        _gate.Dispose();
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "RabbitMQ conectado; publicando eventos en el exchange {Exchange}")]
    private partial void LogConnected(string exchange);
}
