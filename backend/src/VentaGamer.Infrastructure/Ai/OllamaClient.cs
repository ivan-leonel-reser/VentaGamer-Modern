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

        if (!ResolvedAddressesAreSafe(parsed.Host))
        {
            errorCode = "destino_no_permitido";
            return false;
        }

        uri = parsed;
        errorCode = string.Empty;
        return true;
    }

    private bool ResolvedAddressesAreSafe(string host)
    {
        IPAddress[] addresses;
        if (IPAddress.TryParse(host, out var literal))
        {
            addresses = new[] { literal };
        }
        else
        {
            try { addresses = Dns.GetHostAddresses(host); }
            catch (SocketException) { return false; }
            catch (ArgumentException) { return false; }
        }

        if (addresses.Length == 0) return false;

        foreach (var ip in addresses)
        {
            if (IsForbidden(ip))
            {
                _log.LogWarning("URL de IA rechazada: {Host} resuelve a una direccion no permitida", host);
                return false;
            }
        }
        return true;
    }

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
public class OllamaClient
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
    public async Task<string> GetEffectiveBaseUrlAsync(CancellationToken ct = default)
    {
        var stored = (await _settings.GetOrDefaultAsync(SettingKeys.AiBaseUrl, _opts.BaseUrl, ct)).TrimEnd('/');

        if (_urlValidator.TryValidate(stored, out _, out var errorCode))
            return stored;

        _log.LogWarning("URL de Ollama guardada en BD rechazada por la allowlist ({Error}); se usa la de appsettings", errorCode);
        return _opts.BaseUrl.TrimEnd('/');
    }

    public async Task<string> GetEffectiveModelAsync(CancellationToken ct = default)
        => await _settings.GetOrDefaultAsync(SettingKeys.AiModel, _opts.Model, ct);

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
        catch (Exception ex)
        {
            _log.LogDebug("Ollama no disponible: {Msg}", ex.Message);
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
        catch { return null; }
    }

    public record OllamaMessage(string Role, string Content, List<OllamaToolCall>? ToolCalls = null);
    public record OllamaToolCall(OllamaToolFunction Function);
    public record OllamaToolFunction(string Name, JsonElement Arguments);
    public record OllamaChatChunk(string? TokenDelta, OllamaMessage? FinalMessage, bool Done);

    public async IAsyncEnumerable<OllamaChatChunk> ChatStreamAsync(
        IEnumerable<OllamaMessage> messages,
        IEnumerable<object>? tools,
        [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct)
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

        using var res = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
        res.EnsureSuccessStatusCode();

        await using var stream = await res.Content.ReadAsStreamAsync(ct);
        using var reader = new StreamReader(stream);

        var fullContent = new System.Text.StringBuilder();
        List<OllamaToolCall>? finalToolCalls = null;
        string finalRole = "assistant";

        while (!reader.EndOfStream && !ct.IsCancellationRequested)
        {
            var line = await reader.ReadLineAsync(ct);
            if (string.IsNullOrWhiteSpace(line)) continue;

            JsonDocument doc;
            try { doc = JsonDocument.Parse(line); }
            catch (JsonException ex) { _log.LogWarning(ex, "Linea Ollama no parseable: {Line}", line); continue; }

            using (doc)
            {
                var root = doc.RootElement;
                var done = root.TryGetProperty("done", out var d) && d.GetBoolean();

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
                        finalToolCalls = new();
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
                    var finalMsg = new OllamaMessage(finalRole, fullContent.ToString(), finalToolCalls);
                    yield return new OllamaChatChunk(null, finalMsg, true);
                    yield break;
                }
            }
        }
    }
}
