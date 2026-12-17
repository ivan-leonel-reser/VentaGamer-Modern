using System.ComponentModel.DataAnnotations;
using VentaGamer.Api.Auth;
using VentaGamer.Application.Common;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Application.Ai;
using VentaGamer.Application.Settings;
using VentaGamer.Infrastructure.Ai;

namespace VentaGamer.Api.Controllers;

[ApiController]
[Route("api/ai")]
// A10: el chat REST pedia solo [Authorize]; el hub ya exigia chat.use. Mismo criterio en los dos.
[Authorize(Policy = "chat.use")]
public class AiChatController : ControllerBase
{
    private readonly IAiChatService _service;
    private readonly ILogger<AiChatController> _log;

    public AiChatController(IAiChatService service, ILogger<AiChatController> log)
    {
        _service = service;
        _log = log;
    }


    [HttpGet("status")]
    public async Task<IActionResult> Status(CancellationToken ct)
    {
        var available = await _service.IsAvailableAsync(ct);
        return Ok(new { available });
    }

    [HttpGet("conversations")]
    public async Task<IActionResult> List(CancellationToken ct)
    {
        var userId = User.GetUserId();
        return Ok(await _service.GetConversationsAsync(userId, ct));
    }

    [HttpPost("conversations")]
    public async Task<IActionResult> Create(CancellationToken ct)
    {
        var userId = User.GetUserId();
        var id = await _service.CreateConversationAsync(userId, ct);
        return Created($"/api/ai/conversations/{id}", new { id });
    }

    [HttpGet("conversations/{id:int}/messages")]
    public async Task<IActionResult> Messages(int id, CancellationToken ct)
    {
        var userId = User.GetUserId();
        return Ok(await _service.GetMessagesAsync(id, userId, ct));
    }

    [HttpDelete("conversations/{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        var userId = User.GetUserId();
        await _service.DeleteConversationAsync(id, userId, ct);
        return NoContent();
    }

    // ======== Config admin (igual al panel SuperAdmin de InventarioApp) ========

    public record AiConfigDto(string BaseUrl, string Model, bool Available, IReadOnlyList<string>? AvailableModels);
    public record UpdateAiConfigRequest([StringLength(300)] string? BaseUrl, [StringLength(100)] string? Model);

    [HttpGet("config")]
    [Authorize(Policy = "ai.manage")]
    public async Task<IActionResult> GetConfig(
        [FromServices] OllamaClient ollama,
        CancellationToken ct)
    {
        var url = await ollama.GetEffectiveBaseUrlAsync(ct);
        var model = await ollama.GetEffectiveModelAsync(ct);
        var available = await ollama.IsAvailableAsync(ct);
        var models = available ? await ollama.ListModelsAsync(ct) : null;
        return Ok(new AiConfigDto(url, model, available, models));
    }

    [HttpPut("config")]
    [Authorize(Policy = "ai.manage")]
    public async Task<IActionResult> UpdateConfig(
        [FromBody] UpdateAiConfigRequest req,
        [FromServices] ISystemSettingService settings,
        [FromServices] OllamaClient ollama,
        [FromServices] OllamaUrlValidator urlValidator,
        CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(req.BaseUrl))
        {
            // La URL se persiste y despues la usan TODAS las conversaciones: validarla
            // contra la allowlist es lo que evita redirigir el trafico de IA a un tercero (A-5).
            if (!urlValidator.TryValidate(req.BaseUrl, out var uri, out var errorCode))
                throw new RequestValidationException(UrlErrorMessage(errorCode, urlValidator), errorCode);
            if (!await urlValidator.DestinationIsSafeAsync(uri!, ct))
                throw new RequestValidationException(UrlErrorMessage("destino_no_permitido", urlValidator), "destino_no_permitido");

            await settings.SetAsync(SettingKeys.AiBaseUrl, uri!.AbsoluteUri.TrimEnd('/'),
                "URL base donde corre Ollama (debe estar en Ollama:AllowedHosts)", ct);
        }
        if (!string.IsNullOrWhiteSpace(req.Model))
            await settings.SetAsync(SettingKeys.AiModel, req.Model, "Nombre del modelo Ollama", ct);

        // Devolver el estado nuevo
        return await GetConfig(ollama, ct);
    }

    [HttpPost("config/test")]
    [Authorize(Policy = "ai.manage")]
    public async Task<IActionResult> TestConnection(
        [FromBody] UpdateAiConfigRequest req,
        [FromServices] IHttpClientFactory httpFactory,
        [FromServices] OllamaUrlValidator urlValidator,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.BaseUrl))
            throw new RequestValidationException("Indica la URL a probar", "url_requerida");

        if (!urlValidator.TryValidate(req.BaseUrl, out var uri, out var errorCode))
            throw new RequestValidationException(UrlErrorMessage(errorCode, urlValidator), errorCode);

        if (!await urlValidator.DestinationIsSafeAsync(uri!, ct))
            throw new RequestValidationException(UrlErrorMessage("destino_no_permitido", urlValidator), "destino_no_permitido");

        // Cliente con la guarda anti-SSRF (antes: CreateClient() por defecto, que seguia redirecciones).
        var http = httpFactory.CreateClient(OllamaUrlValidator.TestClientName);

        try
        {
            using var res = await http.GetAsync($"{uri!.AbsoluteUri.TrimEnd('/')}/api/tags", ct);
            // Nunca se devuelve el cuerpo remoto ni el status exacto: seria un scanner de red interna.
            return Ok(new { available = res.IsSuccessStatusCode, error = res.IsSuccessStatusCode ? null : "sin_respuesta_valida" });
        }
        catch (Exception ex)
        {
            var correlationId = Guid.NewGuid().ToString("N")[..12];
            _log.LogWarning(ex, "Test de conexion a Ollama fallido (correlationId={CorrelationId})", correlationId);
            // Codigo generico: el detalle (y el timing) no vuelven al cliente (M-7).
            return Ok(new { available = false, error = "sin_respuesta_valida", correlationId });
        }
    }

    private static string UrlErrorMessage(string errorCode, OllamaUrlValidator validator) => errorCode switch
    {
        "esquema_no_permitido" => "Solo se admiten URLs http:// o https://",
        "host_no_permitido" => $"El host no esta habilitado. Permitidos: {string.Join(", ", validator.AllowedHosts)}",
        "destino_no_permitido" => "El host resuelve a una direccion de red no permitida",
        _ => "BaseUrl debe ser una URL absoluta (http://host:puerto)",
    };
}
