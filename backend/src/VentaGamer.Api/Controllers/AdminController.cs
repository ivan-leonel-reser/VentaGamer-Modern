using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using VentaGamer.Application.Admin;

namespace VentaGamer.Api.Controllers;

[ApiController]
[Route("api/admin")]
public class AdminController : ControllerBase
{
    private readonly IAdminService _service;
    public AdminController(IAdminService service) => _service = service;

    private bool TryGetCurrentUserId(out int userId)
        => int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out userId);

    [HttpGet("roles")]
    [Authorize(Policy = "roles.read")]
    public async Task<IActionResult> GetRoles(CancellationToken ct) => Ok(await _service.GetRolesAsync(ct));

    [HttpGet("permissions")]
    [Authorize(Policy = "roles.read")]
    public async Task<IActionResult> GetPermissions(CancellationToken ct) => Ok(await _service.GetPermissionsAsync(ct));

    [HttpPost("roles")]
    [Authorize(Policy = "roles.write")]
    public async Task<IActionResult> CreateRole([FromBody] CreateRoleRequest req, CancellationToken ct)
    {
        try { return Ok(await _service.CreateRoleAsync(req, ct)); }
        catch (InvalidOperationException ex) { return Conflict(new { error = "rol_existe", message = ex.Message }); }
        catch (CircularRoleHierarchyException ex) { return BadRequest(new { error = "ciclo", message = ex.Message }); }
    }

    [HttpPut("roles/{id:int}")]
    [Authorize(Policy = "roles.write")]
    public async Task<IActionResult> UpdateRole(int id, [FromBody] UpdateRoleRequest req, CancellationToken ct)
    {
        try { return Ok(await _service.UpdateRoleAsync(id, req, ct)); }
        catch (RoleNotFoundException) { return NotFound(); }
        catch (CircularRoleHierarchyException ex) { return BadRequest(new { error = "ciclo", message = ex.Message }); }
    }

    [HttpDelete("roles/{id:int}")]
    [Authorize(Policy = "roles.write")]
    public async Task<IActionResult> DeleteRole(int id, CancellationToken ct)
    {
        try { await _service.DeleteRoleAsync(id, ct); return NoContent(); }
        catch (RoleNotFoundException) { return NotFound(); }
        catch (RoleHasUsersException ex) { return Conflict(new { error = "rol_con_usuarios", message = ex.Message }); }
    }

    [HttpGet("users")]
    [Authorize(Policy = "users.register")]
    public async Task<IActionResult> GetUsers(CancellationToken ct) => Ok(await _service.GetUsersAsync(ct));

    /// <summary>
    /// Alta de usuario con rol. Es el reemplazo del <c>roleName</c> que antes aceptaba el
    /// registro publico (C-1): ahora asignar rol exige el permiso users.register.
    /// </summary>
    [HttpPost("users")]
    [Authorize(Policy = "users.register")]
    public async Task<IActionResult> CreateUser([FromBody] CreateUserRequest req, CancellationToken ct)
    {
        try
        {
            var created = await _service.CreateUserAsync(req, ct);
            return Created($"/api/admin/users/{created.Id}", created);
        }
        catch (UsernameTakenException ex) { return Conflict(new { error = "username_existe", message = ex.Message }); }
        catch (RoleNotFoundException ex) { return BadRequest(new { error = "rol_invalido", message = ex.Message }); }
        catch (InvalidOperationException ex) { return BadRequest(new { error = "datos_invalidos", message = ex.Message }); }
    }

    // Bloquear/desbloquear y cambiar rol son operaciones de gestion de privilegios:
    // van con roles.write, no con users.register (A-1).
    [HttpPut("users/{id:int}/blocked")]
    [Authorize(Policy = "roles.write")]
    public async Task<IActionResult> SetBlocked(int id, [FromBody] SetUserBlockedRequest req, CancellationToken ct)
    {
        if (!TryGetCurrentUserId(out var requesterId)) return Unauthorized();

        try { await _service.SetUserBlockedAsync(id, req.IsBlocked, requesterId, ct); return NoContent(); }
        catch (SelfModificationNotAllowedException ex) { return BadRequest(new { error = "auto_modificacion", message = ex.Message }); }
        catch (UserNotFoundException ex) { return NotFound(new { error = "usuario_no_encontrado", message = ex.Message }); }
    }

    [HttpPut("users/{id:int}/role")]
    [Authorize(Policy = "roles.write")]
    public async Task<IActionResult> ChangeRole(int id, [FromBody] ChangeUserRoleRequest req, CancellationToken ct)
    {
        if (!TryGetCurrentUserId(out var requesterId)) return Unauthorized();

        try { await _service.ChangeUserRoleAsync(id, req.RoleId, requesterId, ct); return NoContent(); }
        catch (SelfModificationNotAllowedException ex) { return BadRequest(new { error = "auto_modificacion", message = ex.Message }); }
        catch (RoleNotFoundException) { return NotFound(new { error = "rol_no_encontrado" }); }
        catch (UserNotFoundException ex) { return NotFound(new { error = "usuario_no_encontrado", message = ex.Message }); }
    }
}
