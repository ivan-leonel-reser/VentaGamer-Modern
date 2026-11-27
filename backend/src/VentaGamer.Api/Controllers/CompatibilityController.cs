using System.ComponentModel.DataAnnotations;
using VentaGamer.Application.Common;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using VentaGamer.Application.Compatibility;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Api.Controllers;

/// <summary>
/// Motor de compatibilidad. Todos los endpoints son publicos: son consultas de catalogo,
/// no exponen datos de usuario. Quedan bajo el rate limit global.
/// </summary>
[ApiController]
[Route("api/compatibility")]
[AllowAnonymous]
public class CompatibilityController : ControllerBase
{
    private readonly ICompatibilityService _service;

    public CompatibilityController(ICompatibilityService service) => _service = service;

    /// <summary>Sugerencias para completar la build tras agregar un producto al carrito.</summary>
    /// <param name="cart">Ids ya presentes en el carrito, separados por coma o repetidos.</param>
    [HttpGet("recommendations")]
    public async Task<IActionResult> GetRecommendations(
        [FromQuery] int productId,
        [FromQuery] decimal? budget = null,
        [FromQuery, StringLength(400)] string? cart = null,
        CancellationToken ct = default)
    {
        if (productId <= 0) throw new RequestValidationException("Falta el parametro productId");
        if (budget is <= 0) throw new RequestValidationException("El presupuesto tiene que ser mayor a 0");

        var result = await _service.GetRecommendationsAsync(productId, ParseIds(cart), budget, ct);
        return Ok(result);
    }

    /// <summary>Veredicto de una build completa: reglas violadas, advertencias y faltantes.</summary>
    [HttpPost("check")]
    public async Task<IActionResult> Check([FromBody] CheckBuildRequest req, CancellationToken ct)
    {
        if (req?.ProductIds is null || req.ProductIds.Length == 0)
            throw new RequestValidationException("Hay que mandar al menos un producto");

        if (req.ProductIds.Length > 30)
            throw new RequestValidationException("No se pueden evaluar mas de 30 productos por vez");

        var result = await _service.CheckAsync(req.ProductIds, ct);
        return Ok(result);
    }

    /// <summary>Arma una build completa dentro del presupuesto.</summary>
    /// <summary>
    /// Optimizador exacto (U7): las mejores builds por branch and bound en paralelo, con la
    /// comparacion contra el greedy y las metricas de la busqueda.
    /// </summary>
    [HttpPost("optimize")]
    [EnableRateLimiting("heavy")]
    public async Task<ActionResult<OptimizeResultDto>> Optimize([FromBody] OptimizeBuildRequest req, CancellationToken ct)
        => Ok(await _service.OptimizeAsync(req.Budget, req.UseCase ?? "gaming1080", req.OwnedProductIds ?? [], req.Top, req.Parallel, ct));

    /// <summary>
    /// Sistema multiagente (U6): el mismo armado que /build pero decidido por agentes que negocian
    /// con FIPA Contract Net (un comprador y un vendedor por marca). Devuelve el transcript ACL.
    /// </summary>
    [HttpPost("negotiate")]
    [EnableRateLimiting("heavy")]
    public async Task<ActionResult<NegotiationResultDto>> Negotiate([FromBody] NegotiateBuildRequest req, CancellationToken ct)
    {
        if (req is null || req.Budget <= 0)
            throw new RequestValidationException("El presupuesto tiene que ser mayor a 0");

        return Ok(await _service.NegotiateAsync(
            req.Budget, req.UseCase ?? "gaming1080", req.OwnedProductIds ?? [], req.PreferredBrand, ct));
    }

    [HttpPost("build")]
    public async Task<IActionResult> Build([FromBody] BuildRequest req, CancellationToken ct)
    {
        if (req is null || req.Budget <= 0)
            throw new RequestValidationException("El presupuesto tiene que ser mayor a 0");

        var owned = req.OwnedProductIds ?? Array.Empty<int>();
        if (owned.Length > 20)
            throw new RequestValidationException("No se pueden fijar mas de 20 productos propios");

        var result = await _service.BuildAsync(
            req.Budget, req.UseCase ?? "gaming1080", owned, req.PreferredBrand, ct);
        return Ok(result);
    }

    /// <summary>
    /// Candidatos de un tipo compatibles con TODO lo que hay en el contexto.
    /// Es lo que alimenta el armador guiado paso a paso.
    /// </summary>
    [HttpGet("candidates")]
    public async Task<IActionResult> GetCandidates(
        [FromQuery, StringLength(30)] string type,
        [FromQuery, StringLength(400)] string? context = null,
        [FromQuery] decimal? maxPrice = null,
        [FromQuery] int take = 60,
        CancellationToken ct = default)
    {
        if (!TryParseType(type, out var componentType))
            throw new RequestValidationException($"Tipo de componente invalido: '{type}'. Validos: {string.Join(", ", Enum.GetNames<ComponentType>())}");

        var result = await _service.GetCandidatesAsync(componentType, ParseIds(context), maxPrice, take, ct);
        return Ok(result);
    }

    /// <summary>Catalogo de reglas (R1..R16) para mostrarlas en la UI.</summary>
    [HttpGet("rules")]
    public IActionResult GetRules() =>
        Ok(CompatibilityRuleCatalog.All.Select(kv => new { code = kv.Key.ToString(), rule = kv.Value }));

    /// <summary>Casos de uso soportados por el armador por presupuesto.</summary>
    [HttpGet("use-cases")]
    public IActionResult GetUseCases() => Ok(_service.SupportedUseCases);

    // ------------------------------------------------------------------

    /// <summary>Acepta "1,2,3" y tambien ?cart=1&amp;cart=2. Ignora basura silenciosamente.</summary>
    private static IReadOnlyList<int> ParseIds(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return Array.Empty<int>();

        return raw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(s => int.TryParse(s, out var id) ? id : 0)
            .Where(id => id > 0)
            // Sin Distinct: repetir un id es otra unidad (2 kits de RAM, 2 NVMe) y cuenta para R4/R5/R12.
            .Take(40)
            .ToList();
    }

    internal static bool TryParseType(string? value, out ComponentType type) =>
        Enum.TryParse(value, ignoreCase: true, out type) && Enum.IsDefined(type);
}
