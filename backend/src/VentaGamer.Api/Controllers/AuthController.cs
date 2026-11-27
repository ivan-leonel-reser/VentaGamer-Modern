using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using VentaGamer.Api.Auth;
using VentaGamer.Api.Errors;
using VentaGamer.Application.Auth;

namespace VentaGamer.Api.Controllers;

/// <summary>
/// Autenticacion. El JWT (30 min) va en el cuerpo y el cliente lo guarda en memoria; el refresh
/// token (14 dias, rotativo) viaja SOLO en una cookie HttpOnly + SameSite=Strict acotada a
/// /api: JavaScript no puede leerla (XSS no la roba) y otro sitio no puede mandarla (CSRF).
/// Path=/api (y no /api/auth) para que llegue tambien a la ruta versionada /api/v1/auth/refresh.
/// </summary>
[ApiController]
[Route("api/[controller]")]
public class AuthController : ControllerBase
{
    public const string RefreshCookie = "vg_refresh";
    private const string RefreshCookiePath = "/api";

    /// <summary>Path de las cookies emitidas antes de habilitar /api/v1: se borran al rotar o salir.</summary>
    private const string LegacyRefreshCookiePath = "/api/auth";

    private readonly IAuthService _auth;

    public AuthController(IAuthService auth) => _auth = auth;

    /// <summary>Errores: 401 credenciales_invalidas (mismo para usuario inexistente o lockout), 423 usuario_bloqueado.</summary>
    [HttpPost("login")]
    [EnableRateLimiting("auth")]
    public async Task<ActionResult<AuthResponse>> Login([FromBody] LoginRequest request, CancellationToken ct)
        => Ok(WithCookie(await _auth.LoginAsync(request, ct)));

    /// <summary>
    /// Alta publica. Siempre crea la cuenta con rol "User": el rol NO es parte del contrato (C-1).
    /// Para crear usuarios con otro rol esta <c>POST /api/admin/users</c>.
    /// Errores: 409 username_existe, 400 idioma_invalido / validacion.
    /// </summary>
    [HttpPost("register")]
    [EnableRateLimiting("auth")]
    public async Task<ActionResult<AuthResponse>> Register([FromBody] RegisterRequest request, CancellationToken ct)
        => Created("/api/auth/me", WithCookie(await _auth.RegisterAsync(request, ct)));

    /// <summary>
    /// Canjea la cookie de refresh por un JWT nuevo y la rota. Sin body.
    /// Errores: 401 refresh_invalido (vencida, revocada, usuario bloqueado o reuso detectado).
    /// </summary>
    [HttpPost("refresh")]
    [EnableRateLimiting("auth-refresh")]
    public async Task<ActionResult<AuthResponse>> Refresh(CancellationToken ct)
    {
        var raw = Request.Cookies[RefreshCookie];
        if (string.IsNullOrEmpty(raw))
            return this.AppProblem(new RefreshTokenInvalidException());
        try
        {
            return Ok(WithCookie(await _auth.RefreshAsync(raw, ct)));
        }
        catch (RefreshTokenInvalidException ex)
        {
            // Se responde aca (sin relanzar) para que el Set-Cookie que la borra llegue al cliente.
            ClearCookie();
            return this.AppProblem(ex);
        }
    }

    /// <summary>Cierra la sesion de este dispositivo: revoca el refresh y borra la cookie. Siempre 204.</summary>
    [HttpPost("logout")]
    public async Task<IActionResult> Logout(CancellationToken ct)
    {
        await _auth.LogoutAsync(Request.Cookies[RefreshCookie], ct);
        ClearCookie();
        return NoContent();
    }

    [Authorize]
    [HttpGet("me")]
    public async Task<ActionResult<UserInfo>> Me(CancellationToken ct)
        => Ok(await _auth.GetCurrentUserAsync(User.GetUserId(), ct));

    private AuthResponse WithCookie(AuthSession session)
    {
        DeleteLegacyCookie();
        Response.Cookies.Append(RefreshCookie, session.RefreshToken, new CookieOptions
        {
            HttpOnly = true,
            Secure = Request.IsHttps,
            SameSite = SameSiteMode.Strict,
            Path = RefreshCookiePath,
            Expires = session.RefreshExpiresAtUtc,
            IsEssential = true,
        });
        return session.Response;
    }

    private void ClearCookie()
    {
        DeleteLegacyCookie();
        Response.Cookies.Delete(RefreshCookie, new CookieOptions
        {
            HttpOnly = true,
            Secure = Request.IsHttps,
            SameSite = SameSiteMode.Strict,
            Path = RefreshCookiePath,
        });
    }

    private void DeleteLegacyCookie() => Response.Cookies.Delete(RefreshCookie, new CookieOptions
    {
        HttpOnly = true,
        Secure = Request.IsHttps,
        SameSite = SameSiteMode.Strict,
        Path = LegacyRefreshCookiePath,
    });
}
