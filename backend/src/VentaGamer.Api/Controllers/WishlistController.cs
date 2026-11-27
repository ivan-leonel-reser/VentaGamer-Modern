using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Api.Auth;
using VentaGamer.Application.Wishlist;

namespace VentaGamer.Api.Controllers;

/// <summary>
/// Lista de deseos. Cada producto que se sigue lo vigila el agente vigia: avisa (bandeja + push en
/// vivo) si baja de precio, si llega al precio objetivo o si vuelve a tener stock.
/// </summary>
[ApiController]
[Route("api/[controller]")]
[Authorize(Policy = "wishlist.use")]
public class WishlistController : ControllerBase
{
    private readonly IWishlistService _service;

    public WishlistController(IWishlistService service) => _service = service;

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<WishlistItemDto>>> Get(CancellationToken ct)
        => Ok(await _service.GetAsync(User.GetUserId(), ct));

    /// <summary>
    /// PUT idempotente: agrega el producto o cambia que vigilar. 201 si es alta, 200 si ya estaba.
    /// Body opcional: {notifyPriceDrop, notifyBackInStock, targetPrice}.
    /// </summary>
    [HttpPut("{productId:int}")]
    public async Task<ActionResult<WishlistItemDto>> Put(int productId, [FromBody] UpsertWishlistRequest? req, CancellationToken ct)
    {
        var (item, created) = await _service.UpsertAsync(User.GetUserId(), productId, req ?? new UpsertWishlistRequest(), ct);
        return created ? Created($"/api/wishlist/{productId}", item) : Ok(item);
    }

    /// <summary>Idempotente: 204 aunque el producto no estuviera en la lista.</summary>
    [HttpDelete("{productId:int}")]
    public async Task<IActionResult> Delete(int productId, CancellationToken ct)
    {
        await _service.RemoveAsync(User.GetUserId(), productId, ct);
        return NoContent();
    }
}

/// <summary>Armados de PC guardados. El detalle recalcula precio y compatibilidad con el catalogo de hoy.</summary>
[ApiController]
[Route("api/builds")]
[Authorize(Policy = "wishlist.use")]
public class SavedBuildsController : ControllerBase
{
    private readonly ISavedBuildService _service;

    public SavedBuildsController(ISavedBuildService service) => _service = service;

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<SavedBuildSummaryDto>>> List(CancellationToken ct)
        => Ok(await _service.ListAsync(User.GetUserId(), ct));

    [HttpGet("{id:int}")]
    public async Task<ActionResult<SavedBuildDto>> Get(int id, CancellationToken ct)
        => Ok(await _service.GetAsync(User.GetUserId(), id, ct));

    /// <summary>Errores: 400 productos_invalidos / armado_invalido, 409 demasiados_armados.</summary>
    [HttpPost]
    public async Task<ActionResult<SavedBuildDto>> Create([FromBody] SaveBuildRequest req, CancellationToken ct)
    {
        var dto = await _service.CreateAsync(User.GetUserId(), req, ct);
        return CreatedAtAction(nameof(Get), new { id = dto.Id }, dto);
    }

    [HttpPut("{id:int}")]
    public async Task<ActionResult<SavedBuildDto>> Update(int id, [FromBody] SaveBuildRequest req, CancellationToken ct)
        => Ok(await _service.UpdateAsync(User.GetUserId(), id, req, ct));

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await _service.DeleteAsync(User.GetUserId(), id, ct);
        return NoContent();
    }

    /// <summary>Pasa el armado al carrito con exito parcial: <c>failed</c> lista lo que no entro y por que.</summary>
    [HttpPost("{id:int}/add-to-cart")]
    [Authorize(Policy = "cart.use")]
    public async Task<ActionResult<BuildToCartResult>> AddToCart(int id, CancellationToken ct)
        => Ok(await _service.AddToCartAsync(User.GetUserId(), id, ct));
}
