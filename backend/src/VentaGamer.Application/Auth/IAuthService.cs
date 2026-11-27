using VentaGamer.Application.Common;
namespace VentaGamer.Application.Auth;

public interface IAuthService
{
    Task<AuthResponse> LoginAsync(LoginRequest request, CancellationToken ct = default);
    Task<AuthResponse> RegisterAsync(RegisterRequest request, CancellationToken ct = default);
    Task<UserInfo> GetCurrentUserAsync(int userId, CancellationToken ct = default);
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
