namespace VentaGamer.Domain.Entities;

public enum AiActionStatus { Pending, Confirmed, Rejected, Expired, Failed }

/// <summary>
/// Accion de ESCRITURA que propuso el asistente y que solo se ejecuta si el usuario la confirma
/// (human-in-the-loop, U6). El LLM nunca escribe: crea la propuesta, el servidor arma el resumen
/// (no el modelo, asi un prompt injection no puede disfrazar la accion) y el usuario la acepta
/// o rechaza con un boton.
/// </summary>
public class AiPendingAction
{
    public const int SummaryMaxLength = 300;
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(10);

    public Guid Id { get; private set; }
    public int UserId { get; private set; }
    public string Kind { get; private set; } = default!;
    public string PayloadJson { get; private set; } = default!;
    public string Summary { get; private set; } = default!;
    public AiActionStatus Status { get; private set; }
    public DateTime CreatedAtUtc { get; private set; }
    public DateTime ExpiresAtUtc { get; private set; }
    public DateTime? ResolvedAtUtc { get; private set; }

    /// <summary>Codigo de error si la ejecucion confirmada fallo (ej. stock_insuficiente).</summary>
    public string? FailureCode { get; private set; }

    private AiPendingAction() { }

    public AiPendingAction(int userId, string kind, string payloadJson, string summary, DateTime nowUtc)
    {
        Id = Guid.CreateVersion7();
        UserId = userId;
        Kind = kind;
        PayloadJson = payloadJson;
        Summary = summary.Length > SummaryMaxLength ? summary[..SummaryMaxLength] : summary;
        Status = AiActionStatus.Pending;
        CreatedAtUtc = nowUtc;
        ExpiresAtUtc = nowUtc + Lifetime;
    }

    public void MarkFailed(string code, DateTime nowUtc)
    {
        Status = AiActionStatus.Failed;
        FailureCode = code;
        ResolvedAtUtc = nowUtc;
    }
}
