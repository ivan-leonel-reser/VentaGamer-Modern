using VentaGamer.Application.Common;
namespace VentaGamer.Application.Ai;

public interface IAiChatService
{
    Task<bool> IsAvailableAsync(CancellationToken ct = default);

    /// <summary>
    /// Procesa un mensaje del usuario y devuelve la respuesta completa.
    /// Invoca onToken por cada token mientras el LLM genera (streaming).
    /// </summary>
    Task<AiChatResult> ProcessMessageAsync(
        AiToolContext userContext,
        int conversationId,
        string userMessage,
        Func<string, Task> onToken,
        CancellationToken ct = default);

    Task<int> CreateConversationAsync(int userId, CancellationToken ct = default);
    Task<IReadOnlyList<AiConversationSummaryDto>> GetConversationsAsync(int userId, CancellationToken ct = default);
    Task<IReadOnlyList<AiMessageDto>> GetMessagesAsync(int conversationId, int userId, CancellationToken ct = default);
    Task DeleteConversationAsync(int conversationId, int userId, CancellationToken ct = default);
}

public record AiChatResult(string Content, IReadOnlyList<string> ToolsUsed);

public class AiUnavailableException : AppException
{
    public AiUnavailableException(Exception? inner = null)
        : base("ollama_offline", ProblemKind.ServiceUnavailable, "El asistente IA no esta disponible en este momento.", inner) { }
}

/// <summary>El modelo no termino a tiempo (tope por mensaje o se quedo sin mandar nada).</summary>
public class AiTimeoutException : AppException
{
    public AiTimeoutException(Exception? inner = null)
        : base("ia_tiempo_agotado", ProblemKind.ServiceUnavailable,
               "El asistente tardo demasiado en responder. Proba con una pregunta mas corta.", inner) { }
}

public class AiConversationNotFoundException : AppException
{
    public AiConversationNotFoundException()
        : base("conversacion_no_encontrada", ProblemKind.NotFound, "Conversacion no encontrada o no pertenece al usuario") { }
}
