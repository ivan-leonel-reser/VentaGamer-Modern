using System.Security.Claims;
using VentaGamer.Application.Common;

namespace VentaGamer.Api.Auth;

public static class ClaimsPrincipalExtensions
{
    public const string PermissionClaim = "permission";

    /// <summary>Id del usuario autenticado. Sin claim valido: 401 (antes, int.Parse tiraba un 500).</summary>
    public static int GetUserId(this ClaimsPrincipal user)
        => int.TryParse(user.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : throw new SessionInvalidException();

    public static IReadOnlySet<string> GetPermissions(this ClaimsPrincipal user)
        => user.FindAll(PermissionClaim).Select(c => c.Value).ToHashSet(StringComparer.Ordinal);

    public static bool HasPermission(this ClaimsPrincipal user, string permission)
        => user.HasClaim(PermissionClaim, permission);
}
