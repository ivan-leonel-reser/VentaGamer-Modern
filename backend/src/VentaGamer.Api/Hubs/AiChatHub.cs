using VentaGamer.Application.Common;
using System.Collections.Concurrent;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using VentaGamer.Application.Ai;
using VentaGamer.Infrastructure.Auth;

namespace VentaGamer.Api.Hubs;

[Authorize(Policy = "chat.use")]
public class AiChatHub : Hub
{
    private readonly IAiChatService _ai;
    private readonly TokenSecurityValidator _sessions;
    private readonly ILogger<AiChatHub> _log;

    // Throttle: 10 mensajes por minuto POR USUARIO (no por conexion: reconectar reseteaba
    // el contador y volvia inutil el limite, B-3).
    private static readonly ConcurrentDictionary<int, (int Count, DateTime WindowStart)> Throttle = new();
    private const int MaxMessagesPerWindow = 10;
    private static readonly TimeSpan ThrottleWindow = TimeSpan.FromMinutes(1);

    public AiChatHub(IAiChatService ai, TokenSecurityValidator sessions, ILogger<AiChatHub> log)
    {
        _ai = ai;
        _sessions = sessions;
        _log = log;
    }

    /// <summary>
    /// Etapa 13 (A3): la conexion WebSocket se autentica UNA vez, al conectar. Sin esto, un usuario
    /// bloqueado o degradado seguia chateando (y usando tools con sus permisos viejos) mientras
    /// mantuviera el socket abierto. Ademas de <c>CloseOnAuthenticationExpiration</c> (Program.cs),
    /// cada mensaje revalida el security stamp contra la BD con el mismo validador que la API REST.
    /// </summary>
    private async Task EnsureSessionStillValidAsync(int userId)
    {
        var stamp = Context.User?.FindFirstValue(JwtTokenService.SecurityStampClaim);
        if (await _sessions.IsTokenStillValidAsync(userId, stamp, Context.ConnectionAborted))
            return;

        _log.LogInformation("AiChatHub: sesion revocada para el usuario {UserId}; se cierra la conexion", userId);
        Context.Abort();
        throw new HubException("sesion_revocada");
    }

    public async Task SendMessage(int conversationId, string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return;
        if (text.Length > 2000) text = text[..2000];

        var (userId, username, roleName, perms) = GetUser();
        await EnsureSessionStillValidAsync(userId);

        if (!CheckThrottle(userId, out var retryAfter))
            throw new HubException($"Rate limit excedido, intenta en {retryAfter}s");

        var ctx = new AiToolContext(userId, username, roleName, perms);

        var caller = Clients.Caller;
        var msgId = "ai-" + Guid.NewGuid().ToString("N");

        try
        {
            await caller.SendAsync("AiStreamStart", new { conversationId, messageId = msgId });

            await _ai.ProcessMessageAsync(ctx, conversationId, text,
                async token => await caller.SendAsync("AiStreamToken", new { conversationId, messageId = msgId, token }),
                Context.ConnectionAborted);

            await caller.SendAsync("AiStreamEnd", new { conversationId, messageId = msgId });
        }
        catch (AppException ex)
        {
            // Errores nuestros (IA caida, tiempo agotado, conversacion ajena): el mensaje es propio y seguro.
            await caller.SendAsync("AiStreamError", new { conversationId, messageId = msgId, error = ex.Code, message = ex.Message });
        }
        catch (OperationCanceledException) when (Context.ConnectionAborted.IsCancellationRequested)
        {
            // El cliente se fue: no hay a quien avisarle.
        }
        catch (Exception ex)
        {
            _log.LogError(ex, "AiChatHub error procesando mensaje");
            await caller.SendAsync("AiStreamError", new { conversationId, messageId = msgId, error = "internal", message = "Error interno procesando el mensaje" });
        }
    }

    private (int UserId, string Username, string Role, IReadOnlySet<string> Perms) GetUser()
    {
        var idStr = Context.User?.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!int.TryParse(idStr, out var userId))
            throw new HubException("Sesion invalida");

        var name = Context.User?.FindFirstValue(ClaimTypes.Name) ?? "?";
        var role = Context.User?.FindFirstValue(ClaimTypes.Role) ?? "User";
        var perms = Context.User?.FindAll("permission").Select(c => c.Value).ToHashSet() ?? new HashSet<string>();
        return (userId, name, role, perms);
    }

    private static bool CheckThrottle(int userId, out int retryAfterSeconds)
    {
        retryAfterSeconds = 0;
        var now = DateTime.UtcNow;
        var entry = Throttle.AddOrUpdate(userId,
            _ => (1, now),
            (_, prev) =>
            {
                if (now - prev.WindowStart > ThrottleWindow)
                    return (1, now);
                return (prev.Count + 1, prev.WindowStart);
            });

        PruneStaleEntries(now);

        if (entry.Count > MaxMessagesPerWindow)
        {
            retryAfterSeconds = Math.Max(1, (int)(ThrottleWindow.TotalSeconds - (now - entry.WindowStart).TotalSeconds));
            return false;
        }
        return true;
    }

    // El contador ya no se borra al desconectar (esa era la forma de evadirlo): en cambio se
    // limpian las ventanas vencidas para que el diccionario no crezca sin techo.
    private static void PruneStaleEntries(DateTime now)
    {
        if (Throttle.Count < 512) return;
        foreach (var kv in Throttle)
            if (now - kv.Value.WindowStart > ThrottleWindow)
                Throttle.TryRemove(kv.Key, out _);
    }
}
