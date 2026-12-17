namespace VentaGamer.Domain.Entities;

/// <summary>
/// Refresh token con rotacion (B8). En la BD se guarda solo el SHA-256 del token: un volcado de la
/// tabla no sirve para robar sesiones. Cada uso emite uno nuevo de la misma familia y revoca el
/// anterior; si alguien presenta uno ya rotado (robo + reuso) se revoca la familia entera.
/// </summary>
public class RefreshToken
{
    public int Id { get; private set; }
    public int UserId { get; private set; }
    public string TokenHash { get; private set; } = default!;
    public Guid FamilyId { get; private set; }
    /// <summary>SecurityStamp del usuario al emitirlo: si cambia (bloqueo, rol, password), el refresh muere.</summary>
    public string SecurityStamp { get; private set; } = default!;
    public DateTime CreatedAtUtc { get; private set; }
    public DateTime ExpiresAtUtc { get; private set; }
    public DateTime? RevokedAtUtc { get; private set; }
    public string? ReplacedByHash { get; private set; }
    public string? CreatedByIp { get; private set; }

    private RefreshToken() { }

    public RefreshToken(int userId, string tokenHash, Guid familyId, string securityStamp, DateTime expiresAtUtc, string? ip)
    {
        UserId = userId;
        TokenHash = tokenHash;
        FamilyId = familyId;
        SecurityStamp = securityStamp;
        CreatedAtUtc = DateTime.UtcNow;
        ExpiresAtUtc = expiresAtUtc;
        CreatedByIp = ip is { Length: > 45 } ? ip[..45] : ip;
    }

    public bool IsActive(DateTime nowUtc) => RevokedAtUtc is null && ExpiresAtUtc > nowUtc;

    public void Revoke(DateTime nowUtc, string? replacedByHash = null)
    {
        RevokedAtUtc ??= nowUtc;
        ReplacedByHash ??= replacedByHash;
    }
}
