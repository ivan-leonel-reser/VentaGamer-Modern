using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Api.Auth;
using VentaGamer.Application.Common;
using VentaGamer.Application.Orders;

namespace VentaGamer.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
public class OrdersController : ControllerBase
{
    private readonly IOrderService _service;

    public OrdersController(IOrderService service) => _service = service;

    private bool CanReadAll() => User.HasPermission("orders.read.all");

    /// <summary>Confirma la compra del carrito actual. Errores: carrito_vacio, stock_insuficiente, productos_no_disponibles.</summary>
    [HttpPost("checkout")]
    [Authorize(Policy = "cart.use")]
    public async Task<ActionResult<OrderDto>> Checkout(CancellationToken ct)
    {
        var order = await _service.CheckoutAsync(User.GetUserId(), ct);
        return CreatedAtAction(nameof(GetById), new { id = order.Id }, order);
    }

    [HttpGet("mine")]
    [Authorize(Policy = "orders.read.own")]
    public async Task<ActionResult<IReadOnlyList<OrderDto>>> GetMine(CancellationToken ct)
        => Ok(await _service.GetMyOrdersAsync(User.GetUserId(), ct));

    [HttpGet]
    [Authorize(Policy = "orders.read.all")]
    public async Task<ActionResult<IReadOnlyList<OrderDto>>> GetAll([FromQuery] string? username, CancellationToken ct)
        => Ok(await _service.GetAllOrdersAsync(username, ct));

    [HttpGet("{id:int}")]
    public async Task<ActionResult<OrderDto>> GetById(int id, CancellationToken ct)
        => Ok(await _service.GetByIdAsync(id, User.GetUserId(), CanReadAll(), ct) ?? throw new OrderNotFoundException(id));

    [HttpGet("{id:int}/pdf")]
    public async Task<IActionResult> DownloadPdf(int id, CancellationToken ct)
    {
        var bytes = await _service.GeneratePdfAsync(id, User.GetUserId(), CanReadAll(), ct);
        return File(bytes, "application/pdf", $"VentaGamer-{id}.pdf");
    }
}
