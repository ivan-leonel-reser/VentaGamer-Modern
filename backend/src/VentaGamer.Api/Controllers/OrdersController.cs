using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using VentaGamer.Application.Orders;

namespace VentaGamer.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class OrdersController : ControllerBase
{
    private readonly IOrderService _service;
    private readonly ILogger<OrdersController> _logger;

    public OrdersController(IOrderService service, ILogger<OrdersController> logger)
    {
        _service = service;
        _logger = logger;
    }

    private int CurrentUserId() => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    private bool CanReadAll() => User.HasClaim("permission", "orders.read.all");

    [HttpPost("checkout")]
    [Authorize(Policy = "cart.use")]
    public async Task<IActionResult> Checkout(CancellationToken ct)
    {
        try
        {
            var order = await _service.CheckoutAsync(CurrentUserId(), ct);
            return CreatedAtAction(nameof(GetById), new { id = order.Id }, order);
        }
        catch (EmptyCartException) { return BadRequest(new { error = "carrito_vacio" }); }
        // M1: productos dados de baja del catalogo, con el detalle de cuales son.
        catch (ProductsUnavailableException ex)
        {
            return Conflict(new { error = "productos_no_disponibles", message = ex.Message, products = ex.Products });
        }
        // M8: antes se catcheaba TODA InvalidOperationException como 409 stock_insuficiente, lo que
        // convertia cualquier error interno de EF en un 409 con el mensaje crudo del framework.
        catch (CheckoutStockException ex)
        {
            return Conflict(new { error = "stock_insuficiente", message = ex.Message, products = ex.Products });
        }
        catch (DbUpdateException ex)
        {
            _logger.LogError(ex, "Fallo de persistencia en checkout del usuario {UserId}", CurrentUserId());
            return StatusCode(500, new { error = "error_persistencia", message = "No se pudo confirmar la compra. Intentalo de nuevo." });
        }
    }

    [HttpGet("mine")]
    public async Task<IActionResult> GetMine(CancellationToken ct)
        => Ok(await _service.GetMyOrdersAsync(CurrentUserId(), ct));

    [HttpGet]
    [Authorize(Policy = "orders.read.all")]
    public async Task<IActionResult> GetAll([FromQuery] string? username, CancellationToken ct)
        => Ok(await _service.GetAllOrdersAsync(username, ct));

    [HttpGet("{id:int}")]
    public async Task<IActionResult> GetById(int id, CancellationToken ct)
    {
        var dto = await _service.GetByIdAsync(id, CurrentUserId(), CanReadAll(), ct);
        return dto is null ? NotFound() : Ok(dto);
    }

    [HttpGet("{id:int}/pdf")]
    public async Task<IActionResult> DownloadPdf(int id, CancellationToken ct)
    {
        try
        {
            var bytes = await _service.GeneratePdfAsync(id, CurrentUserId(), CanReadAll(), ct);
            return File(bytes, "application/pdf", $"VentaGamer-{id}.pdf");
        }
        catch (OrderNotFoundException) { return NotFound(); }
    }
}
