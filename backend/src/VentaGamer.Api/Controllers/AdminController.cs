using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Api.Auth;
using VentaGamer.Application.Admin;

namespace VentaGamer.Api.Controllers;

[ApiController]
[Route("api/admin")]
public class AdminController : ControllerBase
{
    private readonly IAdminService _service;

    public AdminController(IAdminService service) => _service = service;

    /// <summary>Solicitante con sus permisos efectivos (claims del JWT revalidado).</summary>
    private AdminRequester Requester() => new(User.GetUserId(), User.GetPermissions());

    [HttpGet("roles")]
    [Authorize(Policy = "roles.read")]
    public async Task<ActionResult<IReadOnlyList<RoleDto>>> GetRoles(CancellationToken ct) => Ok(await _service.GetRolesAsync(ct));

    [HttpGet("permissions")]
    [Authorize(Policy = "roles.read")]
    public async Task<ActionResult<IReadOnlyList<PermissionDto>>> GetPermissions(CancellationToken ct) => Ok(await _service.GetPermissionsAsync(ct));

    /// <summary>Errores: 409 rol_existe, 400 ciclo / permisos_invalidos, 403 privilegios_insuficientes.</summary>
    [HttpPost("roles")]
    [Authorize(Policy = "roles.write")]
    public async Task<ActionResult<RoleDto>> CreateRole([FromBody] CreateRoleRequest req, CancellationToken ct)
    {
        var created = await _service.CreateRoleAsync(req, Requester(), ct);
        return Created($"/api/admin/roles/{created.Id}", created);
    }

    [HttpPut("roles/{id:int}")]
    [Authorize(Policy = "roles.write")]
    public async Task<ActionResult<RoleDto>> UpdateRole(int id, [FromBody] UpdateRoleRequest req, CancellationToken ct)
        => Ok(await _service.UpdateRoleAsync(id, req, Requester(), ct));

    [HttpDelete("roles/{id:int}")]
    [Authorize(Policy = "roles.write")]
    public async Task<IActionResult> DeleteRole(int id, CancellationToken ct)
    {
        await _service.DeleteRoleAsync(id, Requester(), ct);
        return NoContent();
    }

    [HttpGet("users")]
    [Authorize(Policy = "users.register")]
    public async Task<ActionResult<IReadOnlyList<UserListItemDto>>> GetUsers(
        [FromQuery, StringLength(50)] string? search, [FromQuery] int page = 1, [FromQuery] int pageSize = 100, CancellationToken ct = default)
    {
        var result = await _service.GetUsersAsync(search, page, pageSize, ct);
        // Mismo contrato que los listados de pedidos: array en el cuerpo, total y navegacion en headers.
        Response.Headers["X-Total-Count"] = result.TotalItems.ToString(System.Globalization.CultureInfo.InvariantCulture);
        var last = Math.Max(1, (int)Math.Ceiling(result.TotalItems / (double)result.PageSize));
        var q = string.IsNullOrWhiteSpace(search) ? "" : $"&search={Uri.EscapeDataString(search)}";
        string Link(int p, string rel) => $"</api/admin/users?page={p}&pageSize={result.PageSize}{q}>; rel=\"{rel}\"";
        var links = new List<string> { Link(1, "first"), Link(last, "last") };
        if (result.Page > 1) links.Add(Link(result.Page - 1, "prev"));
        if (result.Page < last) links.Add(Link(result.Page + 1, "next"));
        Response.Headers.Link = string.Join(", ", links);
        return Ok(result.Items);
    }

    /// <summary>
    /// Alta de usuario con rol. Es el reemplazo del <c>roleName</c> que antes aceptaba el
    /// registro publico (C-1): ahora asignar rol exige el permiso users.register.
    /// </summary>
    [HttpPost("users")]
    [Authorize(Policy = "users.register")]
    public async Task<ActionResult<UserListItemDto>> CreateUser([FromBody] CreateUserRequest req, CancellationToken ct)
    {
        var created = await _service.CreateUserAsync(req, Requester(), ct);
        return Created($"/api/admin/users/{created.Id}", created);
    }

    // Bloquear/desbloquear y cambiar rol son operaciones de gestion de privilegios:
    // van con roles.write, no con users.register (A-1).
    [HttpPut("users/{id:int}/blocked")]
    [Authorize(Policy = "roles.write")]
    public async Task<IActionResult> SetBlocked(int id, [FromBody] SetUserBlockedRequest req, CancellationToken ct)
    {
        await _service.SetUserBlockedAsync(id, req.IsBlocked, Requester(), ct);
        return NoContent();
    }

    [HttpPut("users/{id:int}/role")]
    [Authorize(Policy = "roles.write")]
    public async Task<IActionResult> ChangeRole(int id, [FromBody] ChangeUserRoleRequest req, CancellationToken ct)
    {
        await _service.ChangeUserRoleAsync(id, req.RoleId, Requester(), ct);
        return NoContent();
    }
}
