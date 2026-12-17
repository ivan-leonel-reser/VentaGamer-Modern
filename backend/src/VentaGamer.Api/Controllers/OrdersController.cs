using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Api.Auth;
using VentaGamer.Application.Orders;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Api.Controllers;

/// <summary>
/// Pedidos. Ademas del CRUD de lectura expone el ciclo de vida (U4) con las restricciones REST que
/// se vieron en la cursada: interfaz uniforme con hipermedia (<c>_links</c>), cache/concurrencia
/// condicional (ETag + If-Match) e idempotencia del POST (Idempotency-Key).
/// </summary>
[ApiController]
[Route("api/[controller]")]
[Authorize]
public partial class OrdersController : ControllerBase
{
    private const string IdempotencyHeader = "Idempotency-Key";

    private readonly IOrderService _service;

    public OrdersController(IOrderService service) => _service = service;

    private OrderRequester Requester() => new(
        User.GetUserId(),
        CanManage: User.HasPermission("orders.manage"),
        CanReadAll: User.HasPermission("orders.read.all"));

    /// <summary>
    /// Confirma la compra del carrito. Mandar <c>Idempotency-Key</c> (uuid) hace segura la repeticion:
    /// la misma clave devuelve el mismo pedido con <c>Idempotent-Replayed: true</c>.
    /// Errores: 400 carrito_vacio / idempotency_key_invalida, 409 stock_insuficiente /
    /// productos_no_disponibles / checkout_en_curso.
    /// </summary>
    [HttpPost("checkout")]
    [Authorize(Policy = "cart.use")]
    public async Task<ActionResult<OrderDto>> Checkout(CancellationToken ct)
    {
        var key = ReadIdempotencyKey();
        var result = await _service.CheckoutAsync(User.GetUserId(), key, ct);
        if (result.Replayed) Response.Headers["Idempotent-Replayed"] = "true";
        SetETag(result.Order);
        return CreatedAtAction(nameof(GetById), new { id = result.Order.Id }, WithLinks(result.Order));
    }

    /// <summary>Mis pedidos, paginados. Total en <c>X-Total-Count</c> y navegacion en <c>Link</c> (RFC 8288).</summary>
    [HttpGet("mine")]
    [Authorize(Policy = "orders.read.own")]
    public async Task<ActionResult<IReadOnlyList<OrderDto>>> GetMine([FromQuery] int page = 1, [FromQuery] int pageSize = 20, CancellationToken ct = default)
    {
        var result = await _service.GetMyOrdersAsync(User.GetUserId(), page, pageSize, ct);
        WritePagination(result, "mine");
        return Ok(result.Items.Select(WithLinks).ToList());
    }

    /// <summary>Todos los pedidos (filtrables por usuario y estado), paginados como <c>mine</c>.</summary>
    [HttpGet]
    [Authorize(Policy = "orders.read.all")]
    public async Task<ActionResult<IReadOnlyList<OrderDto>>> GetAll(
        [FromQuery, StringLength(40)] string? username, [FromQuery] OrderStatus? status,
        [FromQuery] int page = 1, [FromQuery] int pageSize = 50, CancellationToken ct = default)
    {
        var result = await _service.GetAllOrdersAsync(Requester(), username, status, page, pageSize, ct);
        WritePagination(result, "");
        return Ok(result.Items.Select(WithLinks).ToList());
    }

    /// <summary>Detalle. Devuelve ETag; con <c>If-None-Match</c> igual responde 304 sin cuerpo.</summary>
    [HttpGet("{id:int}")]
    public async Task<ActionResult<OrderDto>> GetById(int id, CancellationToken ct)
    {
        var dto = await _service.GetByIdAsync(id, Requester(), ct) ?? throw new OrderNotFoundException(id);
        var etag = ETagFor(dto);
        SetETag(dto);
        if (Request.Headers.IfNoneMatch.Contains(etag)) return StatusCode(StatusCodes.Status304NotModified);
        return Ok(WithLinks(dto));
    }

    /// <summary>
    /// Cambia el estado. El cliente solo puede cancelar su pedido mientras este en Placed;
    /// con orders.manage se recorre Placed→Paid→Shipped→Delivered (o Cancelled antes de enviar).
    /// <c>If-Match</c> (opcional) con el ETag leido evita pisar un cambio ajeno: 412 si no coincide.
    /// </summary>
    [HttpPatch("{id:int}/status")]
    public async Task<ActionResult<OrderDto>> ChangeStatus(int id, [FromBody] ChangeOrderStatusRequest req, CancellationToken ct)
    {
        var dto = await _service.ChangeStatusAsync(id, req.Status!.Value, req.Note, ReadIfMatchVersion(), Requester(), ct);
        SetETag(dto);
        return Ok(WithLinks(dto));
    }

    [HttpGet("{id:int}/pdf")]
    public async Task<IActionResult> DownloadPdf(int id, CancellationToken ct)
    {
        var bytes = await _service.GeneratePdfAsync(id, Requester(), ct);
        return File(bytes, "application/pdf", $"VentaGamer-{id}.pdf");
    }

    // ------------------------------------------------------------------ helpers HTTP

    private string? ReadIdempotencyKey()
    {
        var raw = Request.Headers[IdempotencyHeader].ToString();
        if (string.IsNullOrWhiteSpace(raw)) return null;
        raw = raw.Trim();
        if (!IdempotencyKeyRegex().IsMatch(raw)) throw new InvalidIdempotencyKeyException();
        return raw;
    }

    /// <summary>If-Match: "W/..." o "..." -> la version en base64 (sin comillas). "*" = sin condicion.</summary>
    private string? ReadIfMatchVersion()
    {
        var raw = Request.Headers.IfMatch.ToString();
        if (string.IsNullOrWhiteSpace(raw) || raw.Trim() == "*") return null;
        var value = raw.Trim();
        if (value.StartsWith("W/", StringComparison.Ordinal)) value = value[2..];
        return value.Trim('"');
    }

    private static string ETagFor(OrderDto dto) => $"\"{dto.Version}\"";

    private void SetETag(OrderDto dto) => Response.Headers.ETag = ETagFor(dto);

    private void WritePagination(OrderPage page, string path)
    {
        Response.Headers["X-Total-Count"] = page.TotalItems.ToString(CultureInfo.InvariantCulture);
        var lastPage = Math.Max(1, (int)Math.Ceiling(page.TotalItems / (double)page.PageSize));
        var basePath = string.IsNullOrEmpty(path) ? "/api/orders" : $"/api/orders/{path}";
        // Se conservan los filtros (status, username): "next" tiene que ser la pagina siguiente
        // de ESTA busqueda, no del listado completo.
        var filters = Request.Query
            .Where(q => q.Key is not ("page" or "pageSize"))
            .Select(q => $"&{Uri.EscapeDataString(q.Key)}={Uri.EscapeDataString(q.Value.ToString())}");
        var suffix = string.Concat(filters);
        string Link(int p, string rel) => $"<{basePath}?page={p}&pageSize={page.PageSize}{suffix}>; rel=\"{rel}\"";

        var links = new List<string> { Link(1, "first"), Link(lastPage, "last") };
        if (page.Page > 1) links.Add(Link(page.Page - 1, "prev"));
        if (page.Page < lastPage) links.Add(Link(page.Page + 1, "next"));
        Response.Headers.Link = string.Join(", ", links);
    }

    /// <summary>HATEOAS: el cliente descubre que puede hacer con el pedido sin hardcodear reglas.</summary>
    private OrderDto WithLinks(OrderDto dto)
    {
        var self = $"/api/orders/{dto.Id}";
        var links = new Dictionary<string, LinkDto>
        {
            ["self"] = new(self),
            ["pdf"] = new($"{self}/pdf", Title: "Comprobante PDF"),
        };
        foreach (var next in dto.AllowedTransitions)
        {
            var (rel, title) = next switch
            {
                OrderStatus.Paid => ("pay", "Marcar como pagado"),
                OrderStatus.Shipped => ("ship", "Marcar como enviado"),
                OrderStatus.Delivered => ("deliver", "Marcar como entregado"),
                OrderStatus.Cancelled => ("cancel", "Cancelar pedido"),
                _ => (next.ToString().ToLowerInvariant(), next.ToString()),
            };
            links[rel] = new LinkDto($"{self}/status", "PATCH", title);
        }
        return dto with { Links = links };
    }

    [GeneratedRegex("^[A-Za-z0-9_-]{8,64}$")]
    private static partial Regex IdempotencyKeyRegex();
}
