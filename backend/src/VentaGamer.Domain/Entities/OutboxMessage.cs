namespace VentaGamer.Domain.Entities;

/// <summary>
/// Patron Transactional Outbox (U3, integracion orientada a mensajes). El evento se guarda en la
/// MISMA transaccion que el cambio de negocio (el pedido, el stock): o se guardan los dos o ninguno.
/// Un despachador en segundo plano lo publica despues (SignalR, RabbitMQ, avisos) con reintentos.
/// Sin esto, "guardar el pedido y despues publicar" pierde eventos si el proceso muere en el medio
/// (o publica eventos de pedidos que nunca se confirmaron).
/// </summary>
public class OutboxMessage
{
    public const int MaxAttempts = 8;

    public Guid Id { get; private set; }
    public string Type { get; private set; } = default!;
    public string Payload { get; private set; } = default!;
    public DateTime OccurredAtUtc { get; private set; }
    public DateTime? ProcessedAtUtc { get; private set; }
    public int Attempts { get; private set; }
    public DateTime? NextAttemptAtUtc { get; private set; }
    public string? LastError { get; private set; }

    private OutboxMessage() { }

    public OutboxMessage(string type, string payload)
    {
        Id = Guid.CreateVersion7();
        Type = type;
        Payload = payload;
        OccurredAtUtc = DateTime.UtcNow;
        NextAttemptAtUtc = OccurredAtUtc;
    }

    public void MarkProcessed(DateTime nowUtc)
    {
        ProcessedAtUtc = nowUtc;
        NextAttemptAtUtc = null;
        LastError = null;
    }

    /// <summary>Backoff exponencial (2, 4, 8 ... s). Tras <see cref="MaxAttempts"/> queda en espera manual.</summary>
    public void MarkFailed(DateTime nowUtc, string error)
    {
        Attempts++;
        LastError = error.Length > 500 ? error[..500] : error;
        NextAttemptAtUtc = Attempts >= MaxAttempts ? null : nowUtc.AddSeconds(Math.Pow(2, Attempts));
    }
}
