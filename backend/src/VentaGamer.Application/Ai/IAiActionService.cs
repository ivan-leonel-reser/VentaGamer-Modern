using VentaGamer.Application.Carts;
using VentaGamer.Application.Common;

namespace VentaGamer.Application.Ai;

public record AiActionDto(Guid Id, string Kind, string Summary, string Status, DateTime CreatedAtUtc, DateTime ExpiresAtUtc,
    int? ProductId, int? Quantity, string? FailureCode);

public record AiActionResult(AiActionDto Action, CartDto? Cart);

/// <summary>Propuestas de escritura del asistente que esperan confirmacion humana.</summary>
public interface IAiActionService
{
    /// <summary>La crea la tool del bot. Devuelve la propuesta (resumen armado por el servidor).</summary>
    Task<AiActionDto> ProposeAddToCartAsync(int userId, int productId, int quantity, CancellationToken ct = default);

    Task<IReadOnlyList<AiActionDto>> GetPendingAsync(int userId, CancellationToken ct = default);

    /// <summary>Ejecuta la accion. Una sola vez: confirmar dos veces (o despues de vencida) es 409.</summary>
    Task<AiActionResult> ConfirmAsync(int userId, Guid actionId, CancellationToken ct = default);

    Task<AiActionDto> RejectAsync(int userId, Guid actionId, CancellationToken ct = default);
}

public class AiActionNotFoundException : AppException
{
    public AiActionNotFoundException(Guid id)
        : base("accion_no_encontrada", ProblemKind.NotFound, $"La propuesta {id} no existe") { }
}

public class AiActionNotPendingException : AppException
{
    public AiActionNotPendingException(string status)
        : base("accion_no_pendiente", ProblemKind.Conflict, status == "Expired"
            ? "La propuesta vencio: pedile al asistente que la arme de nuevo"
            : $"La propuesta ya fue resuelta ({status})") { }
}
