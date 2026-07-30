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
public class InvalidCredentialsException : Exception
{
    public InvalidCredentialsException() : base("Credenciales invalidas") { }
}

/// <summary>
/// Solo se lanza cuando las credenciales SON correctas pero un admin bloqueo la cuenta.
/// De esta forma el estado de bloqueo no es enumerable por un anonimo.
/// </summary>
public class UserBlockedException : Exception
{
    public UserBlockedException() : base("El usuario esta bloqueado") { }
}

public class UsernameAlreadyExistsException : Exception
{
    public UsernameAlreadyExistsException(string username)
        : base($"El usuario '{username}' ya existe") { }
}
