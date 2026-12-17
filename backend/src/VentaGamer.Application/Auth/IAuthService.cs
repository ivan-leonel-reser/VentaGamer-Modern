using VentaGamer.Application.Common;
namespace VentaGamer.Application.Auth;

public interface IAuthService
{
    Task<AuthSession> LoginAsync(LoginRequest request, CancellationToken ct = default);
    Task<AuthSession> RegisterAsync(RegisterRequest request, CancellationToken ct = default);
    Task<UserInfo> GetCurrentUserAsync(int userId, CancellationToken ct = default);

    /// <summary>
    /// B8: canjea un refresh token por un JWT nuevo y ROTA el refresh (el viejo queda revocado).
    /// Reusar uno ya rotado (fuera de la ventana de gracia) revoca toda la familia y corta las
    /// sesiones del usuario: es la senal de que alguien lo robo.
    /// </summary>
    Task<AuthSession> RefreshAsync(string refreshToken, CancellationToken ct = default);

    /// <summary>Revoca la familia del refresh token (cierra la sesion de ese dispositivo).</summary>
    Task LogoutAsync(string? refreshToken, CancellationToken ct = default);
}

/// <summary>Respuesta para el cliente + refresh token crudo (viaja SOLO en cookie HttpOnly).</summary>
public record AuthSession(AuthResponse Response, string RefreshToken, DateTime RefreshExpiresAtUtc);

public class RefreshTokenInvalidException : AppException
{
    public RefreshTokenInvalidException()
        : base("refresh_invalido", ProblemKind.Unauthorized, "La sesion vencio. Volve a iniciar sesion.") { }
}

/// <summary>
/// Unica excepcion para "no pudo entrar": usuario inexistente, password incorrecta o
/// lockout temporal por fuerza bruta. Respuesta uniforme para no filtrar existencia de cuentas.
/// </summary>
public class InvalidCredentialsException : AppException
{
    public InvalidCredentialsException()
        : base("credenciales_invalidas", ProblemKind.Unauthorized, "Usuario o contrasena incorrectos") { }
}

/// <summary>
/// Solo se lanza cuando las credenciales SON correctas pero un admin bloqueo la cuenta.
/// De esta forma el estado de bloqueo no es enumerable por un anonimo.
/// </summary>
public class UserBlockedException : AppException
{
    public UserBlockedException()
        : base("usuario_bloqueado", ProblemKind.Locked, "El usuario esta bloqueado") { }
}

public class UsernameAlreadyExistsException : AppException
{
    public UsernameAlreadyExistsException(string username)
        : base("username_existe", ProblemKind.Conflict, $"El usuario '{username}' ya existe") { }
}

public class LanguageNotFoundException : AppException
{
    public LanguageNotFoundException(string code)
        : base("idioma_invalido", ProblemKind.Validation, $"El idioma '{code}' no existe") { }
}
