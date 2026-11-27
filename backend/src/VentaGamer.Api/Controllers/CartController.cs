using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Api.Auth;
using VentaGamer.Application.Carts;

namespace VentaGamer.Api.Controllers;

/// <summary>Carrito del usuario autenticado. Los errores salen como ProblemDetails (manejador global).</summary>
[ApiController]
[Route("api/[controller]")]
[Authorize(Policy = "cart.use")]
public class CartController : ControllerBase
{
    private readonly ICartService _service;

    public CartController(ICartService service) => _service = service;

    /// <summary>Carrito actual. No crea nada: un usuario sin carrito recibe uno vacio (GET seguro).</summary>
    [HttpGet]
    public async Task<ActionResult<CartDto>> Get(CancellationToken ct)
        => Ok(await _service.GetCurrentAsync(User.GetUserId(), ct));

    [HttpPost("items")]
    public async Task<ActionResult<CartDto>> Add([FromBody] AddItemRequest req, CancellationToken ct)
        => Ok(await _service.AddItemAsync(User.GetUserId(), req, ct));

    [HttpPut("items/{cartItemId:int}")]
    public async Task<ActionResult<CartDto>> Update(int cartItemId, [FromBody] UpdateItemRequest req, CancellationToken ct)
        => Ok(await _service.UpdateItemAsync(User.GetUserId(), cartItemId, req, ct));

    /// <summary>
    /// Cambio parcial de un item (JSON Merge Patch, RFC 7396): hoy el unico campo editable es
    /// <c>quantity</c>. PUT queda por compatibilidad; PATCH es la semantica correcta para "cambiar
    /// la cantidad" sin reenviar el recurso entero.
    /// </summary>
    [HttpPatch("items/{cartItemId:int}")]
    [Consumes("application/merge-patch+json", "application/json")]
    public async Task<ActionResult<CartDto>> Patch(int cartItemId, [FromBody] UpdateItemRequest req, CancellationToken ct)
        => Ok(await _service.UpdateItemAsync(User.GetUserId(), cartItemId, req, ct));

    [HttpDelete("items/{cartItemId:int}")]
    public async Task<ActionResult<CartDto>> Remove(int cartItemId, CancellationToken ct)
        => Ok(await _service.RemoveItemAsync(User.GetUserId(), cartItemId, ct));

    [HttpDelete]
    public async Task<IActionResult> Clear(CancellationToken ct)
    {
        await _service.ClearAsync(User.GetUserId(), ct);
        return NoContent();
    }
}
