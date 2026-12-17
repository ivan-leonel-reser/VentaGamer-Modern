using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using VentaGamer.Application.Ai;
using VentaGamer.Domain.Entities;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Ai;

public class AiChatService : IAiChatService
{
    private static readonly JsonElement EmptyArgs = JsonDocument.Parse("{}").RootElement.Clone();

    private readonly AppDbContext _db;
    private readonly OllamaClient _ollama;
    private readonly AiToolRegistry _registry;
    private readonly OllamaOptions _opts;
    private readonly ILogger<AiChatService> _log;

    public AiChatService(
        AppDbContext db,
        OllamaClient ollama,
        AiToolRegistry registry,
        IOptions<OllamaOptions> opts,
        ILogger<AiChatService> log)
    {
        _db = db;
        _ollama = ollama;
        _registry = registry;
        _opts = opts.Value;
        _log = log;
    }

    public Task<bool> IsAvailableAsync(CancellationToken ct = default) => _ollama.IsAvailableAsync(ct);

    public async Task<int> CreateConversationAsync(int userId, CancellationToken ct = default)
    {
        var convo = new AiConversation(userId);
        _db.AiConversations.Add(convo);
        await _db.SaveChangesAsync(ct);
        return convo.Id;
    }

    public async Task<IReadOnlyList<AiConversationSummaryDto>> GetConversationsAsync(int userId, CancellationToken ct = default)
    {
        return await _db.AiConversations.AsNoTracking()
            .Where(c => c.UserId == userId)
            .OrderByDescending(c => c.UpdatedAtUtc ?? c.CreatedAtUtc)
            .Select(c => new AiConversationSummaryDto(c.Id, c.Title, c.UpdatedAtUtc ?? c.CreatedAtUtc, c.Messages.Count))
            .ToListAsync(ct);
    }

    public async Task<IReadOnlyList<AiMessageDto>> GetMessagesAsync(int conversationId, int userId, CancellationToken ct = default)
    {
        var owns = await _db.AiConversations.AnyAsync(c => c.Id == conversationId && c.UserId == userId, ct);
        if (!owns) throw new AiConversationNotFoundException();

        // No devolver assistants intermedios (los que solo contienen tool_calls):
        // el LLM persiste un assistant por cada round del tool-calling loop, pero el usuario
        // solo deberia ver la respuesta final (la que NO tiene ToolCallsJson).
        return await _db.AiMessages.AsNoTracking()
            .Where(m => m.ConversationId == conversationId
                        && (m.Role == AiMessageRole.User
                            || (m.Role == AiMessageRole.Assistant && m.ToolCallsJson == null)))
            .OrderBy(m => m.CreatedAtUtc)
            .Select(m => new AiMessageDto(m.Id, m.Role.ToString().ToLowerInvariant(), m.Content, m.ToolName, m.CreatedAtUtc))
            .ToListAsync(ct);
    }

    public async Task DeleteConversationAsync(int conversationId, int userId, CancellationToken ct = default)
    {
        var convo = await _db.AiConversations.FirstOrDefaultAsync(c => c.Id == conversationId && c.UserId == userId, ct);
        if (convo is null) throw new AiConversationNotFoundException();
        _db.AiConversations.Remove(convo);
        await _db.SaveChangesAsync(ct);
    }

    public async Task<AiChatResult> ProcessMessageAsync(
        AiToolContext userContext,
        int conversationId,
        string userMessage,
        Func<string, Task> onToken,
        CancellationToken ct = default)
    {
        if (!await _ollama.IsAvailableAsync(ct)) throw new AiUnavailableException();

        var convo = await _db.AiConversations
            .FirstOrDefaultAsync(c => c.Id == conversationId && c.UserId == userContext.UserId, ct)
            ?? throw new AiConversationNotFoundException();

        // Persistir el mensaje del usuario
        _db.AiMessages.Add(AiMessage.FromUser(conversationId, userMessage));
        if (convo.Title == "Nueva conversacion")
            convo.Touch(userMessage);
        else
            convo.Touch();
        await _db.SaveChangesAsync(ct);

        // Historial: solo lo que el usuario vio (sus mensajes y las respuestas finales). Los
        // mensajes "tool" sueltos de turnos anteriores, sin el assistant con tool_calls que los
        // origino, confundian a los modelos chicos (A7).
        var history = await _db.AiMessages.AsNoTracking()
            .Where(m => m.ConversationId == conversationId
                        && (m.Role == AiMessageRole.User || (m.Role == AiMessageRole.Assistant && m.ToolCallsJson == null)))
            .OrderByDescending(m => m.CreatedAtUtc).Take(_opts.MaxHistoryMessages)
            .OrderBy(m => m.CreatedAtUtc)
            .ToListAsync(ct);

        var messages = new List<OllamaClient.OllamaMessage>
        {
            new("system", _opts.SystemPrompt + $"\n\nUsuario actual: {userContext.Username} (rol {userContext.RoleName}). Permisos: {string.Join(", ", userContext.Permissions)}")
        };
        messages.AddRange(history.Select(m => new OllamaClient.OllamaMessage(m.Role == AiMessageRole.User ? "user" : "assistant", m.Content)));

        // Tools disponibles segun rol
        var availableTools = _registry.GetAvailableTools(userContext);
        var toolDefs = availableTools.Select(t => new
        {
            type = "function",
            function = new
            {
                name = t.Name,
                description = t.Description,
                parameters = t.ParametersSchema
            }
        }).Cast<object>().ToList();

        // A7: tope total por mensaje (todas las rondas) y tope de silencio del stream.
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(Math.Max(10, _opts.MessageTimeoutSeconds)));
        var idle = TimeSpan.FromSeconds(Math.Max(5, _opts.StreamIdleTimeoutSeconds));

        var toolsUsed = new List<string>();
        string? answer = null;
        var lastBuffer = "";

        try
        {
            var rounds = Math.Max(1, _opts.MaxToolRounds);
            for (var round = 0; round < rounds && answer is null; round++)
            {
                // Ultima ronda sin tools: antes, si el modelo seguia pidiendo tools en la ronda 8,
                // el loop terminaba sin respuesta y el usuario veia un mensaje vacio.
                var lastRound = round == rounds - 1;
                if (lastRound && round > 0)
                    messages.Add(new("system", "Ya no podes usar mas herramientas en esta respuesta. Contesta ahora con la informacion que juntaste; si falta algo, decilo."));

                var buffer = new System.Text.StringBuilder();
                OllamaClient.OllamaMessage? finalMessage = null;
                var truncated = false;

                await foreach (var chunk in _ollama.ChatStreamAsync(messages, lastRound ? null : toolDefs, idle, deadline.Token))
                {
                    if (chunk.TokenDelta is { } token)
                    {
                        buffer.Append(token);
                        await onToken(token);
                    }
                    if (chunk.Done && chunk.FinalMessage is { } final)
                    {
                        finalMessage = final;
                        truncated = chunk.Truncated;
                    }
                }
                lastBuffer = buffer.ToString();

                if (finalMessage is null) break;

                if (finalMessage.ToolCalls is not { Count: > 0 } || lastRound)
                {
                    answer = lastBuffer;
                    if (truncated)
                    {
                        const string note = "\n\n_(La respuesta quedo cortada: el modelo dejo de responder.)_";
                        await onToken(note);
                        answer += note;
                    }
                    break;
                }

                // Persistir el assistant intermedio con sus tool calls (auditoria del razonamiento)
                var toolCallsJson = JsonSerializer.Serialize(finalMessage.ToolCalls.Select(tc => new
                {
                    name = tc.Function.Name,
                    arguments = tc.Function.Arguments.ValueKind == JsonValueKind.Undefined ? "{}" : tc.Function.Arguments.GetRawText()
                }));
                _db.AiMessages.Add(AiMessage.FromAssistant(conversationId, lastBuffer, toolCallsJson));
                messages.Add(finalMessage);

                foreach (var call in finalMessage.ToolCalls)
                {
                    var toolName = call.Function.Name;
                    toolsUsed.Add(toolName);
                    var result = await RunToolAsync(call, availableTools, userContext, deadline.Token);
                    _db.AiMessages.Add(AiMessage.FromTool(conversationId, toolName, result.Content));
                    messages.Add(new OllamaClient.OllamaMessage("tool", result.Content));
                }

                await _db.SaveChangesAsync(ct);
            }
        }
        catch (OperationCanceledException ex) when (deadline.IsCancellationRequested && !ct.IsCancellationRequested)
        {
            // Se paso el tope total: se guarda lo que haya llegado para que no se pierda.
            if (!string.IsNullOrWhiteSpace(lastBuffer))
                _db.AiMessages.Add(AiMessage.FromAssistant(conversationId, lastBuffer + "\n\n_(Respuesta cortada por tiempo.)_"));
            await _db.SaveChangesAsync(ct);
            throw new AiTimeoutException(ex);
        }

        if (string.IsNullOrWhiteSpace(answer))
        {
            answer = "No pude armar una respuesta esta vez. ¿Me lo pedis de nuevo, quizas con otras palabras?";
            await onToken(answer);
        }

        _db.AiMessages.Add(AiMessage.FromAssistant(conversationId, answer));
        await _db.SaveChangesAsync(ct);
        return new AiChatResult(answer, toolsUsed);
    }

    /// <summary>
    /// Ejecuta una tool con los chequeos de permiso. A7: al modelo (y por ende al usuario) nunca le
    /// llega <c>ex.Message</c>: puede traer SQL, rutas o datos internos. Va al log con un id.
    /// </summary>
    private async Task<AiToolResult> RunToolAsync(OllamaClient.OllamaToolCall call, IReadOnlyCollection<IAiTool> availableTools,
        AiToolContext userContext, CancellationToken ct)
    {
        var toolName = call.Function.Name;
        var tool = _registry.FindByName(toolName);
        if (tool is null)
            return new AiToolResult(false, $"La herramienta '{toolName}' no existe. Usa solo las de la lista.");
        if (!availableTools.Contains(tool))
            return new AiToolResult(false, $"Tu rol ({userContext.RoleName}) no tiene los permisos necesarios para '{toolName}'. Falta: {string.Join(", ", tool.RequiredPermissions)}");

        var args = call.Function.Arguments.ValueKind == JsonValueKind.Undefined ? EmptyArgs : call.Function.Arguments;
        try
        {
            return await tool.ExecuteAsync(args, userContext, ct);
        }
        catch (Exception ex) when (ex is ArgumentException or FormatException or JsonException)
        {
            _log.LogInformation(ex, "Tool {Tool}: argumentos invalidos", toolName);
            return new AiToolResult(false, $"Los argumentos para '{toolName}' no son validos. Revisa nombres y tipos segun el esquema y volve a intentar.");
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            var errorId = Guid.NewGuid().ToString("N")[..8];
            _log.LogWarning(ex, "Tool {Tool} fallo (errorId={ErrorId})", toolName, errorId);
            return new AiToolResult(false, $"La herramienta '{toolName}' fallo (error {errorId}). Contale al usuario que no pudiste consultar ese dato ahora.");
        }
    }
}
