using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using VentaGamer.Application.Ai;
using VentaGamer.Application.Settings;

namespace VentaGamer.Infrastructure.Ai;

/// <summary>
/// Guarda contra SSRF (A-5). La URL de Ollama es configurable en runtime desde el panel admin,
/// asi que antes de pegarle a cualquier host se valida:
///   1. esquema http/https (nada de file://, gopher://, etc.)
///   2. host dentro de la allowlist <c>Ollama:AllowedHosts</c> (decision explicita del operador,
///      es lo que habilita loopback / IPs de LAN, que es donde realmente corre Ollama)
///   3. tras resolver DNS, ninguna IP link-local (169.254.x / fe80::), multicast ni "any" —
///      esto se rechaza SIEMPRE, aunque el host este en la allowlist (corta el endpoint de
///      metadata de cloud 169.254.169.254 y el DNS rebinding hacia el).
/// </summary>
public sealed class OllamaUrlValidator
{
    public const string AllowedHostsKey = "Ollama:AllowedHosts";
    public const string TestClientName = "ollama-test";

    private static readonly string[] DefaultAllowedHosts = { "localhost", "127.0.0.1", "ollama", "host.docker.internal" };

    private readonly string[] _allowedHosts;
    private readonly ILogger<OllamaUrlValidator> _log;

    public OllamaUrlValidator(IConfiguration config, ILogger<OllamaUrlValidator> log)
    {
        var configured = config.GetSection(AllowedHostsKey).Get<string[]>();
        _allowedHosts = configured is { Length: > 0 }
            ? configured.Select(h => h.Trim()).Where(h => h.Length > 0).ToArray()
            : DefaultAllowedHosts;
        _log = log;
    }

    public IReadOnlyList<string> AllowedHosts => _allowedHosts;

    /// <summary>
    /// Valida la URL. Devuelve <c>true</c> y la URI normalizada, o <c>false</c> con un codigo de
    /// error generico (apto para devolver al cliente: no filtra nada de la red interna).
    /// </summary>
    public bool TryValidate(string? rawUrl, out Uri? uri, out string errorCode)
    {
        uri = null;
        errorCode = "url_invalida";

        if (string.IsNullOrWhiteSpace(rawUrl)) return false;
        if (!Uri.TryCreate(rawUrl.Trim(), UriKind.Absolute, out var parsed)) return false;

        if (parsed.Scheme != Uri.UriSchemeHttp && parsed.Scheme != Uri.UriSchemeHttps)
        {
            errorCode = "esquema_no_permitido";
            return false;
        }

        if (!string.IsNullOrEmpty(parsed.UserInfo))
        {
            errorCode = "url_invalida";
            return false;
        }

        if (!_allowedHosts.Any(h => string.Equals(h, parsed.Host, StringComparison.OrdinalIgnoreCase)))
        {
            errorCode = "host_no_permitido";
            return false;
        }

        // La resolucion DNS y el chequeo de IPs NO se hacen aca (antes: Dns.GetHostAddresses
        // sincronico en cada ronda del chat). Se hacen al CONECTAR, en el handler de
        // CreateGuardedHandler: asi tambien se cubre el DNS rebinding (la IP que se valida es la
        // misma a la que se conecta) y las redirecciones (desactivadas).
        uri = parsed;
        errorCode = string.Empty;
        return true;
    }

    /// <summary>Chequeo con DNS para dar feedback al admin al guardar/probar una URL.</summary>
    public async Task<bool> DestinationIsSafeAsync(Uri uri, CancellationToken ct)
    {
        try
        {
            var addresses = await ResolveAsync(uri.Host, ct);
            if (addresses.Length > 0 && addresses.All(a => !IsForbidden(a))) return true;
        }
        catch (SocketException) { }
        catch (ArgumentException) { }
        _log.LogWarning("URL de IA rechazada: {Host} resuelve a una direccion no permitida", uri.Host);
        return false;
    }

    private static async Task<IPAddress[]> ResolveAsync(string host, CancellationToken ct)
        => IPAddress.TryParse(host, out var literal) ? new[] { literal } : await Dns.GetHostAddressesAsync(host, ct);

    /// <summary>
    /// Handler para todo HttpClient que le pegue a una URL configurable: sin redirecciones (un
    /// host permitido que responde 302 a 169.254.169.254 esquivaba la guarda) y con la IP
    /// verificada en el momento de abrir el socket.
    /// </summary>
    public static SocketsHttpHandler CreateGuardedHandler() => new()
    {
        AllowAutoRedirect = false,
        ConnectTimeout = TimeSpan.FromSeconds(5),
        PooledConnectionLifetime = TimeSpan.FromMinutes(5),
        ConnectCallback = async (context, ct) =>
        {
            var addresses = await ResolveAsync(context.DnsEndPoint.Host, ct);
            if (addresses.Length == 0 || addresses.Any(IsForbidden))
                throw new HttpRequestException("destino_no_permitido");

            var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
            try
            {
                await socket.ConnectAsync(addresses, context.DnsEndPoint.Port, ct);
                return new NetworkStream(socket, ownsSocket: true);
            }
            catch
            {
                socket.Dispose();
                throw;
            }
        },
    };

    private static bool IsForbidden(IPAddress address)
    {
        if (address.IsIPv6Multicast || address.IsIPv6LinkLocal) return true;
        if (IPAddress.IPv6Any.Equals(address)) return true;

        var ip = address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address;

        if (ip.AddressFamily != AddressFamily.InterNetwork) return false;
        if (IPAddress.Any.Equals(ip)) return true;          // 0.0.0.0

        var b = ip.GetAddressBytes();
        if (b[0] == 169 && b[1] == 254) return true;        // link-local / metadata de cloud
        if (b[0] >= 224) return true;                        // multicast + reservado

        return false;
    }
}

/// <summary>
/// Cliente HTTP a Ollama. Lee URL y modelo desde SystemSettings (BD) en cada request,
/// con fallback a appsettings.json. Permite cambiar la URL en runtime sin reiniciar
/// (mismo patron que ConfiguracionSistema en InventarioApp).
/// </summary>
public partial class OllamaClient
{
    private readonly HttpClient _http;
    private readonly OllamaOptions _opts;
    private readonly ISystemSettingService _settings;
    private readonly OllamaUrlValidator _urlValidator;
    private readonly ILogger<OllamaClient> _log;
    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    public OllamaClient(
        HttpClient http,
        IOptions<OllamaOptions> opts,
        ISystemSettingService settings,
        OllamaUrlValidator urlValidator,
        ILogger<OllamaClient> log)
    {
        _http = http;
        _opts = opts.Value;
        _settings = settings;
        _urlValidator = urlValidator;
        _log = log;
    }

    /// <summary>
    /// URL efectiva de Ollama. La de BD la pudo haber puesto un admin, asi que se revalida
    /// contra la allowlist en cada uso: si no pasa, se cae al valor de appsettings (fail-safe).
    /// </summary>
    // Un OllamaClient vive lo que dura un mensaje (typed client transitorio): URL y modelo se leen
    // de la BD una sola vez por mensaje, no en cada ronda de tools (A10).
    private string? _baseUrl;
    private string? _model;

    public async Task<string> GetEffectiveBaseUrlAsync(CancellationToken ct = default)
        => _baseUrl ??= await ReadEffectiveBaseUrlAsync(ct);

    private async Task<string> ReadEffectiveBaseUrlAsync(CancellationToken ct)
    {
        var stored = (await _settings.GetOrDefaultAsync(SettingKeys.AiBaseUrl, _opts.BaseUrl, ct)).TrimEnd('/');

        if (_urlValidator.TryValidate(stored, out _, out var errorCode))
            return stored;

        _log.LogWarning("URL de Ollama guardada en BD rechazada por la allowlist ({Error}); se usa la de appsettings", errorCode);
        return _opts.BaseUrl.TrimEnd('/');
    }

    public async Task<string> GetEffectiveModelAsync(CancellationToken ct = default)
        => _model ??= await _settings.GetOrDefaultAsync(SettingKeys.AiModel, _opts.Model, ct);

    public async Task<bool> IsAvailableAsync(CancellationToken ct = default)
    {
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(TimeSpan.FromSeconds(3));
            var url = await GetEffectiveBaseUrlAsync(ct);
            using var res = await _http.GetAsync($"{url}/api/tags", cts.Token);
            return res.IsSuccessStatusCode;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or OperationCanceledException)
        {
            _log.LogDebug(ex, "Ollama no disponible");
            return false;
        }
    }

    public record TagInfo(string Name, long Size);
    public record TagsResponse(List<TagInfo> Models);

    public async Task<List<string>?> ListModelsAsync(CancellationToken ct = default)
    {
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(TimeSpan.FromSeconds(5));
            var url = await GetEffectiveBaseUrlAsync(ct);
            using var res = await _http.GetAsync($"{url}/api/tags", cts.Token);
            if (!res.IsSuccessStatusCode) return null;
            var json = await res.Content.ReadAsStringAsync(ct);
            using var doc = JsonDocument.Parse(json);
            if (!doc.RootElement.TryGetProperty("models", out var arr)) return new();
            var names = new List<string>();
            foreach (var m in arr.EnumerateArray())
                if (m.TryGetProperty("name", out var n) && n.GetString() is { } s) names.Add(s);
            return names;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException)
        {
            _log.LogDebug(ex, "No se pudo listar los modelos de Ollama");
            return null;
        }
    }

    public record OllamaMessage(string Role, string Content, List<OllamaToolCall>? ToolCalls = null);
    public record OllamaToolCall(OllamaToolFunction Function);
    public record OllamaToolFunction(string Name, JsonElement Arguments);
    /// <param name="Truncated">El stream termino sin "done": el contenido puede estar incompleto.</param>
    public record OllamaChatChunk(string? TokenDelta, OllamaMessage? FinalMessage, bool Done, bool Truncated = false);

    /// <summary>
    /// Chat en streaming (NDJSON). A7: los errores de red, HTTP o del propio Ollama salen como
    /// <see cref="AiUnavailableException"/>/<see cref="AiTimeoutException"/> (nunca un 500 con el
    /// detalle), una linea que no llega en <paramref name="idleTimeout"/> corta la espera, y un
    /// stream que se cierra sin <c>done</c> devuelve lo recibido marcado como truncado.
    /// </summary>
    public async IAsyncEnumerable<OllamaChatChunk> ChatStreamAsync(
        IEnumerable<OllamaMessage> messages,
        IEnumerable<object>? tools,
        TimeSpan idleTimeout,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct)
    {
        using var res = await SendChatAsync(messages, tools, ct);
        await using var stream = await res.Content.ReadAsStreamAsync(ct);
        using var reader = new StreamReader(stream);

        var fullContent = new System.Text.StringBuilder();
        List<OllamaToolCall>? finalToolCalls = null;
        var finalRole = "assistant";

        while (await ReadLineAsync(reader, idleTimeout, ct) is { } line)
        {
            if (string.IsNullOrWhiteSpace(line)) continue;

            JsonDocument doc;
            try { doc = JsonDocument.Parse(line); }
            catch (JsonException) { LogUnparseableLine(line.Length); continue; }

            using (doc)
            {
                var root = doc.RootElement;
                if (root.TryGetProperty("error", out var error))
                {
                    // Ej.: modelo inexistente o sin memoria. Va al log; al usuario, el mensaje generico.
                    LogOllamaError(Truncate(error.ToString(), 300));
                    throw new AiUnavailableException();
                }

                var done = root.TryGetProperty("done", out var d) && d.ValueKind == JsonValueKind.True;

                if (root.TryGetProperty("message", out var msg))
                {
                    if (msg.TryGetProperty("role", out var rr) && rr.GetString() is { } r) finalRole = r;

                    string? token = null;
                    if (msg.TryGetProperty("content", out var cc) && cc.GetString() is { } c)
                    {
                        token = c;
                        fullContent.Append(c);
                    }

                    if (msg.TryGetProperty("tool_calls", out var tc) && tc.ValueKind == JsonValueKind.Array)
                    {
                        finalToolCalls ??= new();
                        foreach (var call in tc.EnumerateArray())
                        {
                            if (call.TryGetProperty("function", out var fn))
                            {
                                var name = fn.TryGetProperty("name", out var nn) ? nn.GetString() ?? "" : "";
                                var argsEl = fn.TryGetProperty("arguments", out var aa) ? aa.Clone() : default;
                                finalToolCalls.Add(new OllamaToolCall(new OllamaToolFunction(name, argsEl)));
                            }
                        }
                    }

                    if (!string.IsNullOrEmpty(token))
                        yield return new OllamaChatChunk(token, null, false);
                }

                if (done)
                {
                    yield return new OllamaChatChunk(null, new OllamaMessage(finalRole, fullContent.ToString(), finalToolCalls), true);
                    yield break;
                }
            }
        }

        // EOF sin "done": Ollama se reinicio o un proxy corto la conexion.
        if (fullContent.Length == 0 && finalToolCalls is null)
            throw new AiUnavailableException();
        LogStreamTruncated(fullContent.Length);
        yield return new OllamaChatChunk(null, new OllamaMessage(finalRole, fullContent.ToString(), finalToolCalls), true, Truncated: true);
    }

    private async Task<HttpResponseMessage> SendChatAsync(IEnumerable<OllamaMessage> messages, IEnumerable<object>? tools, CancellationToken ct)
    {
        var url = await GetEffectiveBaseUrlAsync(ct);
        var model = await GetEffectiveModelAsync(ct);

        var payload = new
        {
            model,
            messages = messages.Select(m => m.ToolCalls is { Count: > 0 }
                ? (object)new { role = m.Role, content = m.Content, tool_calls = m.ToolCalls }
                : new { role = m.Role, content = m.Content }),
            tools,
            stream = true,
            options = new { temperature = _opts.Temperature }
        };

        using var req = new HttpRequestMessage(HttpMethod.Post, $"{url}/api/chat")
        {
            Content = JsonContent.Create(payload, options: JsonOpts)
        };

        HttpResponseMessage res;
        try
        {
            res = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
        }
        catch (HttpRequestException ex)
        {
            throw new AiUnavailableException(ex);
        }
        catch (TaskCanceledException ex) when (!ct.IsCancellationRequested)
        {
            // HttpClient.Timeout: Ollama no empezo a responder a tiempo (modelo cargando, sin GPU...).
            throw new AiTimeoutException(ex);
        }

        if (!res.IsSuccessStatusCode)
        {
            var body = await res.Content.ReadAsStringAsync(ct);
            LogHttpError((int)res.StatusCode, Truncate(body, 300));
            res.Dispose();
            throw new AiUnavailableException();
        }
        return res;
    }

    private static async Task<string?> ReadLineAsync(StreamReader reader, TimeSpan idleTimeout, CancellationToken ct)
    {
        using var lineCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        lineCts.CancelAfter(idleTimeout);
        try
        {
            return await reader.ReadLineAsync(lineCts.Token);
        }
        catch (OperationCanceledException ex) when (!ct.IsCancellationRequested)
        {
            throw new AiTimeoutException(ex);
        }
        catch (IOException ex)
        {
            throw new AiUnavailableException(ex);
        }
    }

    private static string Truncate(string value, int max) => value.Length > max ? value[..max] + "..." : value;

    [LoggerMessage(Level = LogLevel.Warning, Message = "Ollama devolvio una linea no parseable ({Length} caracteres)")]
    private partial void LogUnparseableLine(int length);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Ollama devolvio un error en el stream: {Error}")]
    private partial void LogOllamaError(string error);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Ollama respondio HTTP {Status}: {Body}")]
    private partial void LogHttpError(int status, string body);

    [LoggerMessage(Level = LogLevel.Warning, Message = "El stream de Ollama se corto sin 'done' ({Length} caracteres recibidos)")]
    private partial void LogStreamTruncated(int length);
}
