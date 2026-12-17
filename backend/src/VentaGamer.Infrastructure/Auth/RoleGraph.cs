using Microsoft.EntityFrameworkCore;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Auth;

/// <summary>
/// Foto en memoria de la jerarquia Composite de roles (padres -> hijos) y de los permisos propios
/// de cada rol. Las tablas son chicas (decenas de filas), asi que cargarlas una vez y recorrer en
/// memoria es mas simple y mas rapido que el BFS con una consulta por nivel que habia antes.
/// <para>
/// Un rol hereda los permisos de TODOS sus ancestros: permisos efectivos(R) = propios(R) ∪
/// propios(cada ancestro de R). <see cref="With"/> permite simular un cambio (otros permisos u
/// otros padres para un rol) y comparar el antes y el despues sin tocar la BD.
/// </para>
/// </summary>
internal sealed class RoleGraph
{
    private readonly Dictionary<int, HashSet<int>> _parentsOf;
    private readonly Dictionary<int, HashSet<string>> _ownPermissions;

    private RoleGraph(Dictionary<int, HashSet<int>> parentsOf, Dictionary<int, HashSet<string>> ownPermissions)
    {
        _parentsOf = parentsOf;
        _ownPermissions = ownPermissions;
    }

    public static async Task<RoleGraph> LoadAsync(AppDbContext db, CancellationToken ct)
    {
        var edges = await db.RoleHierarchies.AsNoTracking()
            .Select(h => new { h.ParentRoleId, h.ChildRoleId })
            .ToListAsync(ct);
        var perms = await db.RolePermissions.AsNoTracking()
            .Select(rp => new { rp.RoleId, rp.Permission.Code })
            .ToListAsync(ct);

        var parentsOf = new Dictionary<int, HashSet<int>>();
        foreach (var e in edges)
            Bucket(parentsOf, e.ChildRoleId).Add(e.ParentRoleId);

        var own = new Dictionary<int, HashSet<string>>();
        foreach (var p in perms)
            BucketS(own, p.RoleId).Add(p.Code);

        return new RoleGraph(parentsOf, own);
    }

    /// <summary>El rol y todos sus ancestros (de quienes hereda).</summary>
    public IReadOnlySet<int> AncestorsAndSelf(int roleId) => Walk(roleId, id => _parentsOf.GetValueOrDefault(id));

    /// <summary>El rol y todos los roles que heredan de el (a quienes afecta un cambio).</summary>
    public IReadOnlySet<int> DescendantsAndSelf(int roleId)
    {
        var childrenOf = new Dictionary<int, HashSet<int>>();
        foreach (var (child, parents) in _parentsOf)
            foreach (var parent in parents)
                Bucket(childrenOf, parent).Add(child);
        return Walk(roleId, id => childrenOf.GetValueOrDefault(id));
    }

    public IReadOnlySet<string> EffectivePermissions(int roleId)
    {
        var result = new HashSet<string>(StringComparer.Ordinal);
        foreach (var id in AncestorsAndSelf(roleId))
            if (_ownPermissions.TryGetValue(id, out var perms))
                result.UnionWith(perms);
        return result;
    }

    /// <summary>Ids de roles cuyos permisos efectivos incluyen <paramref name="permission"/>.</summary>
    public IReadOnlySet<int> RolesGranting(string permission, IEnumerable<int> allRoleIds)
        => allRoleIds.Where(id => EffectivePermissions(id).Contains(permission)).ToHashSet();

    /// <summary>Agregar el arco padre -> hijo crearia un ciclo si el hijo ya es ancestro del padre.</summary>
    public bool WouldCreateCycle(int parentId, int childId)
        => parentId == childId || AncestorsAndSelf(parentId).Contains(childId);

    /// <summary>Copia con otros permisos propios y/o otros padres para un rol (simulacion).</summary>
    public RoleGraph With(int roleId, IEnumerable<string>? ownPermissions = null, IEnumerable<int>? parents = null)
    {
        var parentsOf = _parentsOf.ToDictionary(kv => kv.Key, kv => new HashSet<int>(kv.Value));
        var own = _ownPermissions.ToDictionary(kv => kv.Key, kv => new HashSet<string>(kv.Value, StringComparer.Ordinal));

        if (ownPermissions is not null) own[roleId] = new HashSet<string>(ownPermissions, StringComparer.Ordinal);
        if (parents is not null) parentsOf[roleId] = new HashSet<int>(parents);

        return new RoleGraph(parentsOf, own);
    }

    /// <summary>Copia sin el rol (y sin sus arcos), para simular un borrado.</summary>
    public RoleGraph Without(int roleId)
    {
        var parentsOf = _parentsOf
            .Where(kv => kv.Key != roleId)
            .ToDictionary(kv => kv.Key, kv => new HashSet<int>(kv.Value.Where(p => p != roleId)));
        var own = _ownPermissions
            .Where(kv => kv.Key != roleId)
            .ToDictionary(kv => kv.Key, kv => new HashSet<string>(kv.Value, StringComparer.Ordinal));
        return new RoleGraph(parentsOf, own);
    }

    private static HashSet<int> Walk(int start, Func<int, HashSet<int>?> next)
    {
        var seen = new HashSet<int> { start };
        var queue = new Queue<int>();
        queue.Enqueue(start);
        while (queue.Count > 0)
        {
            var current = queue.Dequeue();
            if (next(current) is not { } neighbours) continue;
            foreach (var n in neighbours)
                if (seen.Add(n)) queue.Enqueue(n);
        }
        return seen;
    }

    private static HashSet<int> Bucket(Dictionary<int, HashSet<int>> map, int key)
    {
        if (!map.TryGetValue(key, out var set)) map[key] = set = new HashSet<int>();
        return set;
    }

    private static HashSet<string> BucketS(Dictionary<int, HashSet<string>> map, int key)
    {
        if (!map.TryGetValue(key, out var set)) map[key] = set = new HashSet<string>(StringComparer.Ordinal);
        return set;
    }
}
