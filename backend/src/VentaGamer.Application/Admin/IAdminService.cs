using VentaGamer.Application.Common;
namespace VentaGamer.Application.Admin;

public interface IAdminService
{
    Task<IReadOnlyList<RoleDto>> GetRolesAsync(CancellationToken ct = default);
    Task<IReadOnlyList<PermissionDto>> GetPermissionsAsync(CancellationToken ct = default);

    // Etapa 13 (A4): toda mutacion recibe al solicitante. Reglas:
    //  - no se otorga (a un rol o a un usuario) un permiso que el solicitante no tiene;
    //  - no se toca un rol/usuario con mas privilegios que el solicitante;
    //  - no se edita el rol propio ni sus ancestros (seria auto-promocion);
    //  - los roles del sistema no se borran y no se deja al sistema sin administrador.
    Task<RoleDto> CreateRoleAsync(CreateRoleRequest request, AdminRequester requester, CancellationToken ct = default);
    Task<RoleDto> UpdateRoleAsync(int roleId, UpdateRoleRequest request, AdminRequester requester, CancellationToken ct = default);
    Task DeleteRoleAsync(int roleId, AdminRequester requester, CancellationToken ct = default);

    Task<UserPage> GetUsersAsync(string? search, int page, int pageSize, CancellationToken ct = default);
    Task<UserListItemDto> CreateUserAsync(CreateUserRequest request, AdminRequester requester, CancellationToken ct = default);
    Task SetUserBlockedAsync(int userId, bool isBlocked, AdminRequester requester, CancellationToken ct = default);
    Task ChangeUserRoleAsync(int userId, int roleId, AdminRequester requester, CancellationToken ct = default);
}

public class RoleNotFoundException : AppException
{
    public RoleNotFoundException(int id)
        : base("rol_no_encontrado", ProblemKind.NotFound, $"Rol {id} no encontrado") { }
}

public class UserNotFoundException : AppException
{
    public UserNotFoundException(int id)
        : base("usuario_no_encontrado", ProblemKind.NotFound, $"Usuario {id} no encontrado") { }
}

public class UsernameTakenException : AppException
{
    public UsernameTakenException(string username)
        : base("username_existe", ProblemKind.Conflict, $"El usuario '{username}' ya existe") { }
}

public class RoleNameTakenException : AppException
{
    public RoleNameTakenException(string name)
        : base("rol_existe", ProblemKind.Conflict, $"Ya existe un rol con nombre '{name}'") { }
}

/// <summary>
/// Un admin no puede cambiarse el rol ni bloquearse a si mismo: evita la auto-promocion
/// y que alguien se deje afuera del sistema por accidente.
/// </summary>
public class SelfModificationNotAllowedException : AppException
{
    public SelfModificationNotAllowedException()
        : base("auto_modificacion", ProblemKind.Forbidden, "No podes modificar tu propia cuenta ni tu propio rol desde el panel de administracion") { }
}

public record UserPage(IReadOnlyList<UserListItemDto> Items, int Page, int PageSize, int TotalItems);

public class RoleHasUsersException : AppException
{
    public RoleHasUsersException(int count)
        : base("rol_con_usuarios", ProblemKind.Conflict, $"No se puede eliminar: {count} usuarios tienen este rol") { }
}

public class CircularRoleHierarchyException : AppException
{
    public CircularRoleHierarchyException()
        : base("ciclo", ProblemKind.Validation, "La jerarquia de roles seria circular") { }
}

/// <summary>
/// Etapa 13 (A4): nadie puede otorgar (a un rol o a un usuario) permisos que no tiene, ni tocar
/// roles o usuarios con mas privilegios que el. Cierra la escalada "WebMaster crea un Admin".
/// </summary>
public class PrivilegeEscalationException : AppException
{
    public PrivilegeEscalationException(IReadOnlyCollection<string> missing)
        : base("privilegios_insuficientes", ProblemKind.Forbidden,
               $"No podes otorgar ni administrar permisos que no tenes: {string.Join(", ", missing.Order())}")
    {
        Extensions = new Dictionary<string, object?> { ["permissions"] = missing.Order().ToArray() };
    }

    public override IReadOnlyDictionary<string, object?> Extensions { get; }
}

public class SystemRoleProtectedException : AppException
{
    public SystemRoleProtectedException(string name)
        : base("rol_de_sistema", ProblemKind.Conflict, $"El rol '{name}' es del sistema y no se puede eliminar") { }
}

public class LastAdministratorException : AppException
{
    public LastAdministratorException()
        : base("ultimo_administrador", ProblemKind.Conflict,
               "Es el ultimo usuario activo que puede administrar roles: el sistema quedaria sin administrador") { }
}

public class InvalidPermissionsException : AppException
{
    public InvalidPermissionsException(IReadOnlyCollection<int> ids)
        : base("permisos_invalidos", ProblemKind.Validation, $"Permisos inexistentes: {string.Join(", ", ids)}") { }
}
