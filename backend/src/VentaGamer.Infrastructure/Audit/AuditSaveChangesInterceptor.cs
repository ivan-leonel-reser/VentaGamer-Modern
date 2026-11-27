using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Diagnostics;
using VentaGamer.Domain.Entities;

namespace VentaGamer.Infrastructure.Audit;

public class AuditSaveChangesInterceptor : SaveChangesInterceptor
{
    /// <summary>Altas pendientes de auditar por contexto: su Id real recien existe despues del INSERT.</summary>
    private static readonly System.Runtime.CompilerServices.ConditionalWeakTable<DbContext, List<(EntityEntry Entry, int? UserId)>> PendingCreates = new();

    private readonly IHttpContextAccessor _http;

    public AuditSaveChangesInterceptor(IHttpContextAccessor http) => _http = http;

    // Entidades cuyas mutaciones se auditan automaticamente.
    private static readonly HashSet<Type> AuditedEntities = new()
    {
        typeof(Product), typeof(Role), typeof(Permission), typeof(RolePermission),
        typeof(RoleHierarchy), typeof(AppUser), typeof(Order),
        // Config de sistema (incluye la URL/modelo de la IA): cambiarla es un evento de seguridad.
        typeof(SystemSetting),
    };

    public override ValueTask<InterceptionResult<int>> SavingChangesAsync(
        DbContextEventData eventData, InterceptionResult<int> result, CancellationToken ct = default)
    {
        if (eventData.Context is null) return base.SavingChangesAsync(eventData, result, ct);

        var userId = TryGetUserId();
        var entries = eventData.Context.ChangeTracker.Entries()
            .Where(e => AuditedEntities.Contains(e.Entity.GetType())
                        && e.State is EntityState.Added or EntityState.Modified or EntityState.Deleted)
            .ToList();

        foreach (var entry in entries)
        {
            if (entry.State == EntityState.Added)
            {
                // A10: antes se registraba el Id temporal de EF (un negativo). Se audita despues
                // del INSERT, cuando la clave ya es la real (ver SavedChangesAsync).
                PendingCreates.GetOrCreateValue(eventData.Context).Add((entry, userId));
                continue;
            }

            var message = entry.State == EntityState.Modified
                ? $"UPDATE {Describe(entry)} fields={ChangedFields(entry)}"
                : $"DELETE {Describe(entry)}";
            eventData.Context.Set<AuditLog>().Add(new AuditLog(entry.Entity.GetType().Name, Truncate(message), userId));
        }

        return base.SavingChangesAsync(eventData, result, ct);
    }

    public override async ValueTask<int> SavedChangesAsync(SaveChangesCompletedEventData eventData, int result, CancellationToken ct = default)
    {
        if (eventData.Context is { } ctx && PendingCreates.TryGetValue(ctx, out var pending) && pending.Count > 0)
        {
            var batch = pending.ToList();
            pending.Clear();
            foreach (var (entry, userId) in batch)
                ctx.Set<AuditLog>().Add(new AuditLog(entry.Entity.GetType().Name, Truncate($"CREATE {Describe(entry)}"), userId));
            // Segundo SaveChanges solo con las entradas de bitacora (AuditLog no se audita, asi que no
            // hay recursion). Dentro de una transaccion explicita queda en la misma transaccion.
            await ctx.SaveChangesAsync(ct);
        }
        return await base.SavedChangesAsync(eventData, result, ct);
    }

    public override Task SaveChangesFailedAsync(DbContextErrorEventData eventData, CancellationToken ct = default)
    {
        if (eventData.Context is { } ctx && PendingCreates.TryGetValue(ctx, out var pending)) pending.Clear();
        return base.SaveChangesFailedAsync(eventData, ct);
    }

    /// <summary>500 caracteres: el limite de la columna.</summary>
    private static string Truncate(string message) => message.Length > 500 ? message[..500] : message;

    private int? TryGetUserId()
    {
        var idStr = _http.HttpContext?.User?.FindFirstValue(ClaimTypes.NameIdentifier);
        return int.TryParse(idStr, out var id) ? id : null;
    }

    private static string Describe(EntityEntry e)
    {
        // Para settings el Id no dice nada: interesa QUE clave se toco (el valor nunca se loguea).
        if (e.Entity is SystemSetting setting)
            return $"{nameof(SystemSetting)}(Key={setting.Key})";

        var pk = e.Metadata.FindPrimaryKey();
        if (pk is null) return e.Entity.GetType().Name;
        var values = pk.Properties.Select(p => $"{p.Name}={e.Property(p.Name).CurrentValue}");
        return $"{e.Entity.GetType().Name}({string.Join(",", values)})";
    }

    private static string ChangedFields(EntityEntry e)
    {
        var changed = e.Properties
            .Where(p => p.IsModified && !p.Metadata.IsPrimaryKey())
            .Select(p => p.Metadata.Name);
        var list = changed.ToList();
        return list.Count == 0 ? "(none)" : string.Join(",", list);
    }
}
