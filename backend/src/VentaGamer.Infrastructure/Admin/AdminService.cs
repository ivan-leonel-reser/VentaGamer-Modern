using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using VentaGamer.Application.Admin;
using VentaGamer.Application.Auth;
using VentaGamer.Domain.Entities;
using VentaGamer.Infrastructure.Auth;
using VentaGamer.Infrastructure.Persistence;
using VentaGamer.Infrastructure.Persistence.Seed;

namespace VentaGamer.Infrastructure.Admin;

/// <summary>
/// Gestion de roles, permisos y usuarios.
/// <para>
/// Etapa 13 (A4) cerro tres huecos:
/// 1) <b>Escalada</b>: quien tenia users.register (WebMaster) podia crear un usuario con rol Admin,
///    y quien tenia roles.write podia sumarle permisos a su propio rol. Ahora nadie otorga ni
///    administra permisos que no tiene, ni edita su propio rol o sus ancestros.
/// 2) <b>Sesiones viejas</b>: editar los permisos de un rol no rotaba el SecurityStamp, asi que los
///    usuarios de ese rol (y de los roles que heredan de el) seguian con los permisos del JWT viejo
///    hasta 30 minutos. Ahora se rotan los stamps de todos los afectados.
/// 3) <b>Integridad</b>: CreateRole guardaba el rol antes que sus permisos (alta a medias si fallaba),
///    no validaba ids, permitia borrar roles del sistema y dejar al sistema sin administrador.
/// </para>
/// </summary>
public class AdminService : IAdminService
{
    /// <summary>Permiso que define a un "administrador" para la regla del ultimo administrador.</summary>
    internal const string AdministrationPermission = "roles.write";

    private static readonly HashSet<string> SystemRoles =
        DbSeeder.RolesCatalog.Select(r => r.Name).ToHashSet(StringComparer.OrdinalIgnoreCase);

    private readonly AppDbContext _db;
    private readonly IPasswordHasher<AppUser> _hasher;
    private readonly IMemoryCache _cache;

    public AdminService(AppDbContext db, IPasswordHasher<AppUser> hasher, IMemoryCache cache)
    {
        _db = db;
        _hasher = hasher;
        _cache = cache;
    }

    // ===================================================================== lectura

    public async Task<IReadOnlyList<RoleDto>> GetRolesAsync(CancellationToken ct = default)
    {
        var roles = await _db.Roles.AsNoTracking()
            .Include(r => r.RolePermissions)
            .Include(r => r.Parents)
            .OrderBy(r => r.Name)
            .ToListAsync(ct);

        return roles.Select(r => new RoleDto(
            r.Id, r.Name, r.Description,
            r.RolePermissions.Select(rp => rp.PermissionId).ToList(),
            r.Parents.Select(h => h.ParentRoleId).ToList()
        )).ToList();
    }

    public async Task<IReadOnlyList<PermissionDto>> GetPermissionsAsync(CancellationToken ct = default)
    {
        return await _db.Permissions.AsNoTracking()
            .OrderBy(p => p.Code)
            .Select(p => new PermissionDto(p.Id, p.Code, p.Description))
            .ToListAsync(ct);
    }

    public const int MaxUsersPageSize = 200;

    /// <summary>A10: paginado y con busqueda (antes traia la tabla entera).</summary>
    public async Task<UserPage> GetUsersAsync(string? search, int page, int pageSize, CancellationToken ct = default)
    {
        page = Math.Max(1, page);
        pageSize = Math.Clamp(pageSize, 1, MaxUsersPageSize);

        var query = _db.Users.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(u => u.Username.Contains(term));
        }

        var total = await query.CountAsync(ct);
        var items = await query
            .OrderBy(u => u.Username)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(u => new UserListItemDto(u.Id, u.Username, u.Role.Name, u.IsBlocked, u.Language.Code, u.CreatedAtUtc))
            .ToListAsync(ct);
        return new UserPage(items, page, pageSize, total);
    }

    // ===================================================================== roles

    public async Task<RoleDto> CreateRoleAsync(CreateRoleRequest req, AdminRequester requester, CancellationToken ct = default)
    {
        var name = req.Name.Trim();
        if (await _db.Roles.AnyAsync(r => r.Name == name, ct))
            throw new RoleNameTakenException(name);

        var permissionCodes = await ResolvePermissionCodesAsync(req.PermissionIds, ct);
        var parentIds = (req.ParentRoleIds ?? []).Distinct().ToList();
        await EnsureRolesExistAsync(parentIds, ct);

        // Rol nuevo = sus permisos + los heredados de los padres elegidos. Todo eso debe estar
        // dentro de lo que el solicitante tiene.
        var graph = await RoleGraph.LoadAsync(_db, ct);
        var inherited = parentIds.SelectMany(graph.EffectivePermissions);
        EnsureWithin(requester, permissionCodes.Values.Concat(inherited));

        var strategy = _db.Database.CreateExecutionStrategy();
        var roleId = await strategy.ExecuteAsync(async () =>
        {
            _db.ChangeTracker.Clear();
            await using var tx = await _db.Database.BeginTransactionAsync(ct);

            var role = new Role(name, req.Description?.Trim() ?? "");
            _db.Roles.Add(role);
            await _db.SaveChangesAsync(ct);

            foreach (var pid in permissionCodes.Keys)
                _db.RolePermissions.Add(new RolePermission(role.Id, pid));
            foreach (var parentId in parentIds)
                _db.RoleHierarchies.Add(new RoleHierarchy(parentId, role.Id));

            await _db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return role.Id;
        });

        return await BuildDtoAsync(roleId, ct);
    }

    public async Task<RoleDto> UpdateRoleAsync(int roleId, UpdateRoleRequest req, AdminRequester requester, CancellationToken ct = default)
    {
        var role = await _db.Roles.FirstOrDefaultAsync(r => r.Id == roleId, ct)
                   ?? throw new RoleNotFoundException(roleId);

        var graph = await RoleGraph.LoadAsync(_db, ct);
        await EnsureNotOwnRoleOrAncestorAsync(roleId, requester, graph, ct);

        var permissionCodes = await ResolvePermissionCodesAsync(req.PermissionIds, ct);
        List<int>? newParents = req.ParentRoleIds?.Distinct().ToList();
        if (newParents is not null)
        {
            await EnsureRolesExistAsync(newParents, ct);
            // Ciclo: un padre nuevo que ya hereda (directa o indirectamente) de este rol.
            var descendants = graph.DescendantsAndSelf(roleId);
            if (newParents.Any(descendants.Contains))
                throw new CircularRoleHierarchyException();
        }

        var after = graph.With(roleId, permissionCodes.Values, newParents);

        // El cambio afecta al rol y a todos los que heredan de el: el solicitante tiene que poder
        // administrar a cada uno, antes y despues del cambio.
        var affected = graph.DescendantsAndSelf(roleId);
        foreach (var id in affected)
        {
            EnsureWithin(requester, graph.EffectivePermissions(id));
            EnsureWithin(requester, after.EffectivePermissions(id));
        }

        role.Rename(req.Description?.Trim() ?? "");

        var existingPerms = await _db.RolePermissions.Where(rp => rp.RoleId == roleId).ToListAsync(ct);
        _db.RolePermissions.RemoveRange(existingPerms);
        foreach (var pid in permissionCodes.Keys)
            _db.RolePermissions.Add(new RolePermission(roleId, pid));

        if (newParents is not null)
        {
            var existingParents = await _db.RoleHierarchies.Where(h => h.ChildRoleId == roleId).ToListAsync(ct);
            _db.RoleHierarchies.RemoveRange(existingParents);
            foreach (var parentId in newParents)
                _db.RoleHierarchies.Add(new RoleHierarchy(parentId, roleId));
        }

        // Solo se cortan las sesiones de los roles cuyos permisos efectivos cambiaron de verdad.
        var changedRoles = affected
            .Where(id => !graph.EffectivePermissions(id).SetEquals(after.EffectivePermissions(id)))
            .ToHashSet();

        var rotated = await RotateStampsForRolesAsync(changedRoles, ct);
        await _db.SaveChangesAsync(ct);
        InvalidateSessions(rotated);

        return await BuildDtoAsync(roleId, ct);
    }

    public async Task DeleteRoleAsync(int roleId, AdminRequester requester, CancellationToken ct = default)
    {
        var role = await _db.Roles.FirstOrDefaultAsync(r => r.Id == roleId, ct)
                   ?? throw new RoleNotFoundException(roleId);

        if (SystemRoles.Contains(role.Name)) throw new SystemRoleProtectedException(role.Name);

        var graph = await RoleGraph.LoadAsync(_db, ct);
        await EnsureNotOwnRoleOrAncestorAsync(roleId, requester, graph, ct);

        var affected = graph.DescendantsAndSelf(roleId);
        foreach (var id in affected)
            EnsureWithin(requester, graph.EffectivePermissions(id));

        var userCount = await _db.Users.CountAsync(u => u.RoleId == roleId, ct);
        if (userCount > 0) throw new RoleHasUsersException(userCount);

        var perms = await _db.RolePermissions.Where(rp => rp.RoleId == roleId).ToListAsync(ct);
        _db.RolePermissions.RemoveRange(perms);

        var hier = await _db.RoleHierarchies.Where(h => h.ChildRoleId == roleId || h.ParentRoleId == roleId).ToListAsync(ct);
        _db.RoleHierarchies.RemoveRange(hier);

        _db.Roles.Remove(role);

        // Los roles hijos pierden lo que heredaban del rol borrado: sus usuarios re-loguean.
        var after = graph.Without(roleId);
        var changed = affected
            .Where(id => id != roleId && !graph.EffectivePermissions(id).SetEquals(after.EffectivePermissions(id)))
            .ToHashSet();
        var rotated = await RotateStampsForRolesAsync(changed, ct);

        await _db.SaveChangesAsync(ct);
        InvalidateSessions(rotated);
    }

    // ===================================================================== usuarios

    public async Task<UserListItemDto> CreateUserAsync(CreateUserRequest req, AdminRequester requester, CancellationToken ct = default)
    {
        if (await _db.Users.AnyAsync(u => u.Username == req.Username, ct))
            throw new UsernameTakenException(req.Username);

        var role = await _db.Roles.FirstOrDefaultAsync(r => r.Id == req.RoleId, ct)
                   ?? throw new RoleNotFoundException(req.RoleId);

        // Cierre de la escalada principal: con users.register (WebMaster) se podia dar de alta
        // un usuario Admin y entrar con el.
        var graph = await RoleGraph.LoadAsync(_db, ct);
        EnsureWithin(requester, graph.EffectivePermissions(role.Id));

        var langCode = string.IsNullOrWhiteSpace(req.LanguageCode) ? "es" : req.LanguageCode;
        var lang = await _db.Languages.FirstOrDefaultAsync(l => l.Code == langCode, ct)
                   ?? throw new LanguageNotFoundException(langCode);

        var user = new AppUser(req.Username, "", role.Id, lang.Id);
        user.ChangePassword(_hasher.HashPassword(user, req.Password));

        _db.Users.Add(user);
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ex.InnerException is Microsoft.Data.SqlClient.SqlException { Number: 2601 or 2627 })
        {
            // A9: dos altas simultaneas con el mismo nombre pasaban el AnyAsync y la segunda daba 500.
            throw new UsernameTakenException(req.Username);
        }

        return new UserListItemDto(user.Id, user.Username, role.Name, user.IsBlocked, lang.Code, user.CreatedAtUtc);
    }

    public async Task SetUserBlockedAsync(int userId, bool isBlocked, AdminRequester requester, CancellationToken ct = default)
    {
        if (userId == requester.UserId) throw new SelfModificationNotAllowedException();

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == userId, ct)
                   ?? throw new UserNotFoundException(userId);

        var graph = await RoleGraph.LoadAsync(_db, ct);
        var targetPerms = graph.EffectivePermissions(user.RoleId);
        EnsureWithin(requester, targetPerms);

        if (isBlocked && targetPerms.Contains(AdministrationPermission))
            await EnsureAnotherAdministratorRemainsAsync(userId, graph, ct);

        // Block/Unblock rotan el SecurityStamp: los JWT vivos del usuario dejan de valer.
        if (isBlocked) user.Block(); else user.Unblock();
        await _db.SaveChangesAsync(ct);
        TokenSecurityValidator.Invalidate(_cache, userId);
    }

    public async Task ChangeUserRoleAsync(int userId, int roleId, AdminRequester requester, CancellationToken ct = default)
    {
        // Sin esto, cualquiera con el permiso podria auto-promoverse a Admin.
        if (userId == requester.UserId) throw new SelfModificationNotAllowedException();

        var user = await _db.Users.FirstOrDefaultAsync(u => u.Id == userId, ct)
                   ?? throw new UserNotFoundException(userId);
        if (!await _db.Roles.AnyAsync(r => r.Id == roleId, ct))
            throw new RoleNotFoundException(roleId);

        var graph = await RoleGraph.LoadAsync(_db, ct);
        var currentPerms = graph.EffectivePermissions(user.RoleId);
        var newPerms = graph.EffectivePermissions(roleId);
        EnsureWithin(requester, currentPerms); // no degradar a alguien con mas poder
        EnsureWithin(requester, newPerms);     // no promover por encima de uno mismo

        if (currentPerms.Contains(AdministrationPermission) && !newPerms.Contains(AdministrationPermission))
            await EnsureAnotherAdministratorRemainsAsync(userId, graph, ct);

        // ChangeRole rota el SecurityStamp: el token viejo (con los permisos viejos) se cae.
        user.ChangeRole(roleId);
        await _db.SaveChangesAsync(ct);
        TokenSecurityValidator.Invalidate(_cache, userId);
    }

    // ===================================================================== reglas

    /// <summary>
    /// Solo cuentan los permisos privilegiados: otorgar <c>cart.use</c> no es escalada, otorgar
    /// <c>roles.write</c> sin tenerlo si (ver <see cref="PermissionCatalog.IsPrivileged"/>).
    /// </summary>
    private static void EnsureWithin(AdminRequester requester, IEnumerable<string> permissions)
    {
        var missing = permissions
            .Where(PermissionCatalog.IsPrivileged)
            .Where(p => !requester.Permissions.Contains(p))
            .ToHashSet(StringComparer.Ordinal);
        if (missing.Count > 0) throw new PrivilegeEscalationException(missing);
    }

    /// <summary>Editar el rol propio, o uno del que se hereda, cambia los permisos de uno mismo.</summary>
    private async Task EnsureNotOwnRoleOrAncestorAsync(int roleId, AdminRequester requester, RoleGraph graph, CancellationToken ct)
    {
        var requesterRoleId = await _db.Users.AsNoTracking()
            .Where(u => u.Id == requester.UserId)
            .Select(u => (int?)u.RoleId)
            .FirstOrDefaultAsync(ct);

        if (requesterRoleId is { } own && graph.AncestorsAndSelf(own).Contains(roleId))
            throw new SelfModificationNotAllowedException();
    }

    private async Task EnsureAnotherAdministratorRemainsAsync(int excludedUserId, RoleGraph graph, CancellationToken ct)
    {
        var allRoleIds = await _db.Roles.AsNoTracking().Select(r => r.Id).ToListAsync(ct);
        var adminRoles = graph.RolesGranting(AdministrationPermission, allRoleIds).ToList();

        var others = await _db.Users.AsNoTracking()
            .CountAsync(u => u.Id != excludedUserId && !u.IsBlocked && adminRoles.Contains(u.RoleId), ct);

        if (others == 0) throw new LastAdministratorException();
    }

    /// <summary>Valida que los ids existan (antes: FK violada = 500) y devuelve id -> codigo.</summary>
    private async Task<Dictionary<int, string>> ResolvePermissionCodesAsync(IEnumerable<int> ids, CancellationToken ct)
    {
        var wanted = ids.Distinct().ToList();
        var found = await _db.Permissions.AsNoTracking()
            .Where(p => wanted.Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, p => p.Code, ct);

        var unknown = wanted.Where(id => !found.ContainsKey(id)).ToList();
        if (unknown.Count > 0) throw new InvalidPermissionsException(unknown);
        return found;
    }

    private async Task EnsureRolesExistAsync(IReadOnlyCollection<int> roleIds, CancellationToken ct)
    {
        if (roleIds.Count == 0) return;
        var existing = await _db.Roles.AsNoTracking().Where(r => roleIds.Contains(r.Id)).Select(r => r.Id).ToListAsync(ct);
        var missing = roleIds.Except(existing).FirstOrDefault();
        if (missing != 0) throw new RoleNotFoundException(missing);
    }

    /// <summary>Rota el SecurityStamp de los usuarios de esos roles (queda pendiente de SaveChanges).</summary>
    private async Task<IReadOnlyList<int>> RotateStampsForRolesAsync(IReadOnlySet<int> roleIds, CancellationToken ct)
    {
        if (roleIds.Count == 0) return [];
        var users = await _db.Users.Where(u => roleIds.Contains(u.RoleId)).ToListAsync(ct);
        foreach (var u in users) u.RefreshSecurityStamp();
        return users.Select(u => u.Id).ToList();
    }

    private void InvalidateSessions(IEnumerable<int> userIds)
    {
        foreach (var id in userIds) TokenSecurityValidator.Invalidate(_cache, id);
    }

    private async Task<RoleDto> BuildDtoAsync(int roleId, CancellationToken ct)
    {
        var role = await _db.Roles.AsNoTracking()
            .Include(r => r.RolePermissions)
            .Include(r => r.Parents)
            .FirstAsync(r => r.Id == roleId, ct);
        return new RoleDto(role.Id, role.Name, role.Description,
            role.RolePermissions.Select(rp => rp.PermissionId).ToList(),
            role.Parents.Select(h => h.ParentRoleId).ToList());
    }
}
