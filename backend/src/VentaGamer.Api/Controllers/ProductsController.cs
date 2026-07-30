using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Application.Compatibility;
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
    [AllowAnonymous]
    public async Task<IActionResult> GetPaginated(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 16,
        [FromQuery] string? search = null,
        [FromQuery] string? category = null,
        CancellationToken ct = default)
    {
        var result = await _service.GetPaginatedAsync(page, pageSize, search, category, ct);
        return Ok(result);
    }

    [HttpGet("{id:int}")]
    [AllowAnonymous]
    public async Task<IActionResult> GetById(int id, CancellationToken ct)
    {
        // Hallazgo B-2 (seguridad): los productos desactivados (soft-delete) solo se exponen
        // a quien puede administrarlos; para el resto el detalle es 404 como el listado.
        var dto = await _service.GetByIdAsync(id, CanManageProducts(), ct);
        return dto is null ? NotFound() : Ok(dto);
    }

    [HttpGet("categories")]
    [AllowAnonymous]
    public async Task<IActionResult> GetCategories(CancellationToken ct)
    {
        var cats = await _service.GetCategoriesAsync(ct);
        return Ok(cats);
    }

    /// <summary>Ficha tecnica del producto. 404 si no es un componente de PC.</summary>
    [HttpGet("{id:int}/spec")]
    [AllowAnonymous]
    public async Task<IActionResult> GetSpec(int id, CancellationToken ct)
    {
        var spec = await _compatibility.GetSpecAsync(id, ct);
        return spec is null
            ? NotFound(new { error = "sin_ficha", message = "Ese producto no tiene ficha tecnica de componente" })
            : Ok(spec);
    }

    /// <summary>
    /// Productos de <paramref name="type"/> compatibles con el producto indicado.
    /// Atajo de /api/compatibility/candidates para el caso de un solo item de contexto.
    /// </summary>
    [HttpGet("compatible-with/{id:int}")]
    [AllowAnonymous]
    public async Task<IActionResult> GetCompatibleWith(
        int id,
        [FromQuery] string type,
        [FromQuery] decimal? maxPrice = null,
        [FromQuery] int take = 60,
        CancellationToken ct = default)
    {
        if (!CompatibilityController.TryParseType(type, out var componentType))
            return BadRequest(new { error = "invalido", message = $"Tipo de componente invalido: '{type}'" });

        var result = await _compatibility.GetCandidatesAsync(componentType, new[] { id }, maxPrice, take, ct);
        return Ok(result);
    }

    [HttpPost]
    [Authorize(Policy = "products.write")]
    public async Task<IActionResult> Create([FromBody] ProductCreateRequest req, CancellationToken ct)
    {
        // A3: el DTO ahora trae data annotations. [ApiController] ya corta con 400 antes de entrar,
        // pero el chequeo explicito deja el contrato claro y sobrevive a un SuppressModelStateInvalidFilter.
        if (!ModelState.IsValid) return BadRequest(BuildValidationError());

        try
        {
            var created = await _service.CreateAsync(req, ct);
            return CreatedAtAction(nameof(GetById), new { id = created.Id }, created);
        }
        // Ultima linea de defensa: invariantes del dominio (precio negativo, titulo/categoria en blanco).
        catch (ArgumentException ex) { return BadRequest(new { error = "invalido", message = ex.Message }); }
    }

    [HttpPut("{id:int}")]
    [Authorize(Policy = "products.write")]
    public async Task<IActionResult> Update(int id, [FromBody] ProductUpdateRequest req, CancellationToken ct)
    {
        if (!ModelState.IsValid) return BadRequest(BuildValidationError());

        try
        {
            var updated = await _service.UpdateAsync(id, req, ct);
            return Ok(updated);
        }
        catch (ProductNotFoundException) { return NotFound(); }
        catch (ArgumentException ex) { return BadRequest(new { error = "invalido", message = ex.Message }); }
    }

    [HttpDelete("{id:int}")]
    [Authorize(Policy = "products.write")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        try
        {
            await _service.DeleteAsync(id, ct);
            return NoContent();
        }
        catch (ProductNotFoundException) { return NotFound(); }
    }

    private bool CanManageProducts() => User.HasClaim("permission", "products.write");

    private object BuildValidationError()
    {
        var detalle = ModelState
            .Where(kv => kv.Value?.Errors.Count > 0)
            .ToDictionary(
                kv => kv.Key,
                kv => kv.Value!.Errors.Select(e => e.ErrorMessage).ToArray());

        return new { error = "invalido", message = "Los datos enviados no son validos", detalle };
    }
}
