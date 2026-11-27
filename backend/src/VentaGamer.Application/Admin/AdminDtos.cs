using System.ComponentModel.DataAnnotations;

namespace VentaGamer.Application.Admin;

public record RoleDto(int Id, string Name, string Description, IReadOnlyList<int> PermissionIds, IReadOnlyList<int> ParentRoleIds);
public record PermissionDto(int Id, string Code, string Description);

public record CreateRoleRequest(
    [Required(ErrorMessage = "El nombre del rol es obligatorio")]
    [StringLength(50, MinimumLength = 2, ErrorMessage = "El nombre debe tener entre 2 y 50 caracteres")]
    [RegularExpression("^[A-Za-z0-9 _.-]{2,50}$", ErrorMessage = "El nombre solo admite letras, numeros, espacio, punto, guion y guion bajo")]
    string Name,

    [StringLength(200, ErrorMessage = "La descripcion admite hasta 200 caracteres")]
    string Description,

    [Required, MaxLength(100, ErrorMessage = "Demasiados permisos")]
    List<int> PermissionIds,

    [MaxLength(20, ErrorMessage = "Demasiados roles padre")]
    List<int>? ParentRoleIds);

public record UpdateRoleRequest(
    [StringLength(200, ErrorMessage = "La descripcion admite hasta 200 caracteres")]
    string Description,

    [Required, MaxLength(100, ErrorMessage = "Demasiados permisos")]
    List<int> PermissionIds,

    [MaxLength(20, ErrorMessage = "Demasiados roles padre")]
    List<int>? ParentRoleIds);

/// <summary>
/// Quien ejecuta una operacion de administracion: su id y sus permisos efectivos (los del JWT,
/// revalidado contra la BD en cada request). Las reglas anti-escalada se evaluan contra esto.
/// </summary>
public record AdminRequester(int UserId, IReadOnlySet<string> Permissions);

public record UserListItemDto(int Id, string Username, string RoleName, bool IsBlocked, string LanguageCode, DateTime CreatedAtUtc);
public record SetUserBlockedRequest(bool IsBlocked);
public record ChangeUserRoleRequest(int RoleId);

/// <summary>
/// Alta de usuario desde el panel admin. Es el unico camino para crear una cuenta
/// con un rol distinto de "User" (el registro publico ya no acepta rol).
/// </summary>
public record CreateUserRequest(
    [Required(ErrorMessage = "El usuario es obligatorio")]
    [StringLength(40, MinimumLength = 3, ErrorMessage = "El usuario debe tener entre 3 y 40 caracteres")]
    [RegularExpression("^[a-zA-Z0-9._-]{3,40}$", ErrorMessage = "El usuario solo admite letras, numeros, punto, guion y guion bajo")]
    string Username,

    [Required(ErrorMessage = "La contrasena es obligatoria")]
    [StringLength(200, MinimumLength = 10, ErrorMessage = "La contrasena debe tener al menos 10 caracteres")]
    string Password,

    [Range(1, int.MaxValue, ErrorMessage = "RoleId invalido")]
    int RoleId,

    [RegularExpression("^[a-z]{2}$", ErrorMessage = "El idioma debe ser un codigo ISO de 2 letras (es, en, pt)")]
    string? LanguageCode = null
);
