using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Api.Http;
using VentaGamer.Application.Compatibility;
using VentaGamer.Application.Common;
using VentaGamer.Application.Products;

namespace VentaGamer.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class ProductsController : ControllerBase
{
    private readonly IProductService _service;
    private readonly ICompatibilityService _compatibility;

    public ProductsController(IProductService service, ICompatibilityService compatibility)
    {
        _service = service;
        _compatibility = compatibility;
    }

    [HttpGet]
    [ConditionalGet]
    [AllowAnonymous]
    public async Task<IActionResult> GetPaginated(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 16,
        [FromQuery, StringLength(100)] string? search = null,
        [FromQuery, StringLength(50)] string? category = null,
        CancellationToken ct = default)
    {
        var result = await _service.GetPaginatedAsync(page, pageSize, search, category, ct);
        return Ok(result);
    }

    [HttpGet("{id:int}")]
    [ConditionalGet]
    [AllowAnonymous]
    public async Task<IActionResult> GetById(int id, CancellationToken ct)
    {
        // Hallazgo B-2 (seguridad): los productos desactivados (soft-delete) solo se exponen
        // a quien puede administrarlos; para el resto el detalle es 404 como el listado.
        var dto = await _service.GetByIdAsync(id, CanManageProducts(), ct);
        return Ok(dto ?? throw new ProductNotFoundException(id));
    }

    [HttpGet("categories")]
    [ConditionalGet]
    [AllowAnonymous]
    public async Task<IActionResult> GetCategories(CancellationToken ct)
    {
        var cats = await _service.GetCategoriesAsync(ct);
        return Ok(cats);
    }

    /// <summary>Ficha tecnica del producto. 404 si no es un componente de PC.</summary>
    [HttpGet("{id:int}/spec")]
    [ConditionalGet]
    [AllowAnonymous]
    public async Task<IActionResult> GetSpec(int id, CancellationToken ct)
    {
        var spec = await _compatibility.GetSpecAsync(id, ct)
                   ?? throw new ResourceNotFoundException("sin_ficha", "Ese producto no tiene ficha tecnica de componente");
        return Ok(spec);
    }

    /// <summary>
    /// Productos de <paramref name="type"/> compatibles con el producto indicado.
    /// Atajo de /api/compatibility/candidates para el caso de un solo item de contexto.
    /// </summary>
    [HttpGet("compatible-with/{id:int}")]
    [AllowAnonymous]
    public async Task<IActionResult> GetCompatibleWith(
        int id,
        [FromQuery, StringLength(30)] string type,
        [FromQuery] decimal? maxPrice = null,
        [FromQuery] int take = 60,
        CancellationToken ct = default)
    {
        if (!CompatibilityController.TryParseType(type, out var componentType))
            throw new RequestValidationException($"Tipo de componente invalido: '{type}'");

        var result = await _compatibility.GetCandidatesAsync(componentType, new[] { id }, maxPrice, take, ct);
        return Ok(result);
    }

    /// <summary>"Comprados juntos": productos que suelen ir en el mismo pedido que este.</summary>
    [HttpGet("{id:int}/bought-together")]
    [ConditionalGet]
    [AllowAnonymous]
    public async Task<IActionResult> GetBoughtTogether(int id, [FromQuery] int take = 4, CancellationToken ct = default)
        => Ok(await _service.GetBoughtTogetherAsync(id, take, ct));

    [HttpPost]
    [Authorize(Policy = "products.write")]
    public async Task<IActionResult> Create([FromBody] ProductCreateRequest req, CancellationToken ct)
    {
        // A3: el DTO trae data annotations; [ApiController] corta con 400 (ValidationProblemDetails)
        // antes de entrar. Las invariantes del dominio (ArgumentException) las traduce el manejador global.
        var created = await _service.CreateAsync(req, ct);
        return CreatedAtAction(nameof(GetById), new { id = created.Id }, created);
    }

    [HttpPut("{id:int}")]
    [Authorize(Policy = "products.write")]
    public async Task<IActionResult> Update(int id, [FromBody] ProductUpdateRequest req, CancellationToken ct)
        => Ok(await _service.UpdateAsync(id, req, ct));

    [HttpDelete("{id:int}")]
    [Authorize(Policy = "products.write")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await _service.DeleteAsync(id, ct);
        return NoContent();
    }

    private bool CanManageProducts() => User.HasClaim("permission", "products.write");
}
