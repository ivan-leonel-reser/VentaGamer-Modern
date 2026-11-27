using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using VentaGamer.Api.Auth;
using VentaGamer.Application.Auth;

namespace VentaGamer.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public class AuthController : ControllerBase
{
    private readonly IAuthService _auth;

    public AuthController(IAuthService auth) => _auth = auth;

    [HttpPost("login")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Login([FromBody] LoginRequest request, CancellationToken ct)
    {
        // Errores: 401 credenciales_invalidas (mismo para usuario inexistente o lockout), 423 usuario_bloqueado.
        return Ok(await _auth.LoginAsync(request, ct));
    }

    /// <summary>
    /// Alta publica. Siempre crea la cuenta con rol "User": el rol NO es parte del contrato (C-1).
    /// Para crear usuarios con otro rol esta <c>POST /api/admin/users</c>.
    /// </summary>
    [HttpPost("register")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> Register([FromBody] RegisterRequest request, CancellationToken ct)
    {
        // Errores: 409 username_existe, 400 idioma_invalido / validacion.
        var result = await _auth.RegisterAsync(request, ct);
        return Created("/api/auth/me", result);
    }

    [Authorize]
    [HttpGet("me")]
    public async Task<IActionResult> Me(CancellationToken ct)
    {
        var info = await _auth.GetCurrentUserAsync(User.GetUserId(), ct);
        return Ok(info);
    }
}
