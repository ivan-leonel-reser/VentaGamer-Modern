using System.ComponentModel.DataAnnotations;

namespace VentaGamer.Application.Auth;

public record LoginRequest(
    [Required(ErrorMessage = "El usuario es obligatorio")]
    [StringLength(60, ErrorMessage = "El usuario no puede superar los 60 caracteres")]
    string Username,

    [Required(ErrorMessage = "La contrasena es obligatoria")]
    [StringLength(200, ErrorMessage = "La contrasena no puede superar los 200 caracteres")]
    string Password
);

/// <summary>
/// Registro publico. NO acepta rol: el alta publica siempre queda en el rol "User".
/// El alta con rol se hace por <c>POST /api/admin/users</c> (policy users.register).
/// </summary>
public record RegisterRequest(
    [Required(ErrorMessage = "El usuario es obligatorio")]
    [StringLength(40, MinimumLength = 3, ErrorMessage = "El usuario debe tener entre 3 y 40 caracteres")]
    [RegularExpression("^[a-zA-Z0-9._-]{3,40}$", ErrorMessage = "El usuario solo admite letras, numeros, punto, guion y guion bajo")]
    string Username,

    [Required(ErrorMessage = "La contrasena es obligatoria")]
    [StringLength(200, MinimumLength = 10, ErrorMessage = "La contrasena debe tener al menos 10 caracteres")]
    string Password,

    [RegularExpression("^[a-z]{2}$", ErrorMessage = "El idioma debe ser un codigo ISO de 2 letras (es, en, pt)")]
    string? LanguageCode = null
);

public record AuthResponse(
    string AccessToken,
    DateTime ExpiresAtUtc,
    UserInfo User
);

public record UserInfo(
    int Id,
    string Username,
    string RoleName,
    string LanguageCode,
    IReadOnlyCollection<string> Permissions
);
