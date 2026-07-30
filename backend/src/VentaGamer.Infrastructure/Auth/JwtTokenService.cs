using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using VentaGamer.Application.Auth;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Auth;

public class JwtTokenService
{
    /// <summary>Claim con la version de sesion del usuario (<c>AppUser.SecurityStamp</c>).</summary>
    public const string SecurityStampClaim = "security_stamp";

    private readonly JwtOptions _opts;

    public JwtTokenService(IOptions<JwtOptions> opts) => _opts = opts.Value;

    public (string token, DateTime expiresUtc) Generate(
        int userId, string username, string roleName, string securityStamp, IEnumerable<string> permissions)
    {
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_opts.SigningKey));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

        var claims = new List<Claim>
        {
            new(JwtRegisteredClaimNames.Sub, userId.ToString()),
            new(JwtRegisteredClaimNames.UniqueName, username),
            new(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString("N")),
            new(ClaimTypes.NameIdentifier, userId.ToString()),
            new(ClaimTypes.Name, username),
            new(ClaimTypes.Role, roleName),
            new(SecurityStampClaim, securityStamp),
        };

        foreach (var perm in permissions)
            claims.Add(new Claim("permission", perm));

        var expires = DateTime.UtcNow.AddMinutes(_opts.AccessTokenMinutes);

        var token = new JwtSecurityToken(
            issuer: _opts.Issuer,
            audience: _opts.Audience,
            claims: claims,
            notBefore: DateTime.UtcNow,
            expires: expires,
            signingCredentials: creds);

        return (new JwtSecurityTokenHandler().WriteToken(token), expires);
    }
}

/// <summary>
/// Revalida cada JWT contra la BD: si el <c>SecurityStamp</c> del usuario cambio (bloqueo,
/// cambio de rol, cambio de password) o la cuenta esta bloqueada, el token se rechaza.
/// Cachea el snapshot ~30s para no pegarle a la BD en cada request.
/// </summary>
public class TokenSecurityValidator
{
    /// <summary>Ventana de cache. Es el peor caso de demora para que una revocacion tenga efecto.</summary>
    public static readonly TimeSpan CacheWindow = TimeSpan.FromSeconds(30);

    private readonly AppDbContext _db;
    private readonly IMemoryCache _cache;

    public TokenSecurityValidator(AppDbContext db, IMemoryCache cache)
    {
        _db = db;
        _cache = cache;
    }

    public static string CacheKey(int userId) => $"auth:stamp:{userId}";

    /// <summary>Invalida el snapshot cacheado para que la revocacion sea inmediata.</summary>
    public static void Invalidate(IMemoryCache cache, int userId) => cache.Remove(CacheKey(userId));

    public async Task<bool> IsTokenStillValidAsync(int userId, string? securityStamp, CancellationToken ct = default)
    {
        if (string.IsNullOrEmpty(securityStamp)) return false;

        var key = CacheKey(userId);
        if (!_cache.TryGetValue<UserSecuritySnapshot>(key, out var snapshot) || snapshot is null)
        {
            snapshot = await _db.Users.AsNoTracking()
                .Where(u => u.Id == userId)
                .Select(u => new UserSecuritySnapshot(u.SecurityStamp, u.IsBlocked))
                .FirstOrDefaultAsync(ct);

            if (snapshot is null) return false;

            _cache.Set(key, snapshot, new MemoryCacheEntryOptions
            {
                AbsoluteExpirationRelativeToNow = CacheWindow,
                Size = 1,
            });
        }

        return !snapshot.IsBlocked && string.Equals(snapshot.SecurityStamp, securityStamp, StringComparison.Ordinal);
    }

    private record UserSecuritySnapshot(string SecurityStamp, bool IsBlocked);
}
