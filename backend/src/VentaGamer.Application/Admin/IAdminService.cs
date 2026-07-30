namespace VentaGamer.Application.Admin;

public interface IAdminService
{
    Task<IReadOnlyList<RoleDto>> GetRolesAsync(CancellationToken ct = default);
    Task<IReadOnlyList<PermissionDto>> GetPermissionsAsync(CancellationToken ct = default);
    Task<RoleDto> CreateRoleAsync(CreateRoleRequest request, CancellationToken ct = default);
    Task<RoleDto> UpdateRoleAsync(int roleId, UpdateRoleRequest request, CancellationToken ct = default);
    Task DeleteRoleAsync(int roleId, CancellationToken ct = default);

    Task<IReadOnlyList<UserListItemDto>> GetUsersAsync(CancellationToken ct = default);
    Task<UserListItemDto> CreateUserAsync(CreateUserRequest request, CancellationToken ct = default);

    /// <param name="requesterUserId">Id del usuario que ejecuta la accion (no puede ser el mismo que <paramref name="userId"/>).</param>
    Task SetUserBlockedAsync(int userId, bool isBlocked, int requesterUserId, CancellationToken ct = default);

    /// <param name="requesterUserId">Id del usuario que ejecuta la accion (no puede ser el mismo que <paramref name="userId"/>).</param>
    Task ChangeUserRoleAsync(int userId, int roleId, int requesterUserId, CancellationToken ct = default);
}

public class RoleNotFoundException : Exception
{
    public RoleNotFoundException(int id) : base($"Rol {id} no encontrado") { }
}

public class UserNotFoundException : Exception
{
    public UserNotFoundException(int id) : base($"Usuario {id} no encontrado") { }
}

public class UsernameTakenException : Exception
{
    public UsernameTakenException(string username) : base($"El usuario '{username}' ya existe") { }
}

/// <summary>
/// Un admin no puede cambiarse el rol ni bloquearse a si mismo: evita la auto-promocion
/// y que alguien se deje afuera del sistema por accidente.
/// </summary>
public class SelfModificationNotAllowedException : Exception
{
    public SelfModificationNotAllowedException()
        : base("No podes modificar tu propia cuenta desde el panel de administracion") { }
}

public class RoleHasUsersException : Exception
{
    public RoleHasUsersException(int count) : base($"No se puede eliminar: {count} usuarios tienen este rol") { }
}

public class CircularRoleHierarchyException : Exception
{
    public CircularRoleHierarchyException() : base("La jerarquia de roles seria circular") { }
}
