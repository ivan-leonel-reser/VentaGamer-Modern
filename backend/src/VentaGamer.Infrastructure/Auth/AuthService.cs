using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;
using VentaGamer.Application.Auth;
using VentaGamer.Domain.Entities;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Auth;

public class AuthService : IAuthService
{
    /// <summary>Rol unico del registro publico. No es configurable a proposito (ver C-1).</summary>
    private const string PublicRegistrationRole = "User";

    private const string AuditModule = "Auth";

    /// <summary>Ventana en la que reusar un refresh recien rotado NO se considera robo (dos pestañas a la vez).</summary>
    internal static readonly TimeSpan RefreshReuseGrace = TimeSpan.FromSeconds(30);

    private readonly AppDbContext _db;
    private readonly IPasswordHasher<AppUser> _hasher;
    private readonly JwtTokenService _jwt;
    private readonly IHttpContextAccessor _http;
    private readonly JwtOptions _jwtOptions;
    private readonly IMemoryCache _cache;

    // Hash señuelo: se verifica cuando el usuario no existe para que el costo (y el tiempo)
    // de un login fallido sea el mismo exista o no la cuenta.
    private static readonly AppUser DecoyUser = new("__decoy__", "", 0, 0);
    private static string? _decoyHash;

    public AuthService(AppDbContext db, IPasswordHasher<AppUser> hasher, JwtTokenService jwt, IHttpContextAccessor http,
        IOptions<JwtOptions> jwtOptions, IMemoryCache cache)
    {
        _db = db;
        _hasher = hasher;
        _jwt = jwt;
        _http = http;
        _jwtOptions = jwtOptions.Value;
        _cache = cache;
    }

    public async Task<AuthSession> LoginAsync(LoginRequest request, CancellationToken ct = default)
    {
        var now = DateTime.UtcNow;

        var user = await _db.Users
            .Include(u => u.Role)
            .Include(u => u.Language)
            .FirstOrDefaultAsync(u => u.Username == request.Username, ct);

        if (user is null)
        {
            // Mismo trabajo criptografico que si existiera: cierra el oraculo de timing.
            BurnHashCycles(request.Password);
            await AuditAsync($"LOGIN_FAIL usuario inexistente '{Sanitize(request.Username)}'", null, ct);
            throw new InvalidCredentialsException();
        }

        // Lockout temporal automatico: no incrementamos el contador (si no, un atacante
        // podria extenderlo indefinidamente) pero igual verificamos el hash por timing.
        if (user.IsLockedOut(now))
        {
            BurnHashCycles(request.Password);
            await AuditAsync($"LOGIN_BLOCKED lockout temporal hasta {user.LockoutEndUtc:O}", user.Id, ct);
            throw new InvalidCredentialsException();
        }

        var verify = _hasher.VerifyHashedPassword(user, user.PasswordHash, request.Password);
        if (verify == PasswordVerificationResult.Failed)
        {
            var (attempts, lockoutEnd) = await RegisterFailedLoginAtomicallyAsync(user.Id, ct);
            var lockedNow = attempts >= AppUser.MaxFailedAttempts;
            await AuditAsync(lockedNow
                ? $"LOGIN_LOCKOUT {attempts} intentos fallidos, bloqueo temporal hasta {lockoutEnd:O}"
                : $"LOGIN_FAIL password incorrecta (intento {attempts})", user.Id, ct);
            throw new InvalidCredentialsException();
        }

        // El bloqueo administrativo se informa recien despues de validar la password:
        // asi no es enumerable por un anonimo.
        if (user.IsBlocked)
        {
            await AuditAsync("LOGIN_BLOCKED cuenta bloqueada por administracion", user.Id, ct);
            throw new UserBlockedException();
        }

        if (verify == PasswordVerificationResult.SuccessRehashNeeded)
            user.ChangePassword(_hasher.HashPassword(user, request.Password));

        user.RegisterSuccessfulLogin();
        AddAudit("LOGIN_OK", user.Id);
        var session = await IssueSessionAsync(user, familyId: Guid.NewGuid(), ct);
        await PurgeOldRefreshTokensAsync(user.Id, ct);
        return session;
    }

    public async Task<AuthSession> RegisterAsync(RegisterRequest request, CancellationToken ct = default)
    {
        if (await _db.Users.AnyAsync(u => u.Username == request.Username, ct))
            throw new UsernameAlreadyExistsException(request.Username);

        // El rol NO viene del cliente: el alta publica siempre es "User".
        var role = await _db.Roles.FirstOrDefaultAsync(r => r.Name == PublicRegistrationRole, ct)
                   ?? throw new InvalidOperationException($"Rol '{PublicRegistrationRole}' no existe");

        var langCode = string.IsNullOrWhiteSpace(request.LanguageCode) ? "es" : request.LanguageCode;
        var lang = await _db.Languages.FirstOrDefaultAsync(l => l.Code == langCode, ct)
                   ?? throw new LanguageNotFoundException(langCode);

        var user = new AppUser(request.Username, "", role.Id, lang.Id);
        user.ChangePassword(_hasher.HashPassword(user, request.Password));

        _db.Users.Add(user);
        AddAudit($"REGISTER alta publica '{Sanitize(user.Username)}' (rol {PublicRegistrationRole})", null);
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (IsUniqueViolation(ex))
        {
            // A9: dos altas simultaneas con el mismo usuario. El indice unico gana la carrera;
            // antes la segunda terminaba en 500.
            throw new UsernameAlreadyExistsException(request.Username);
        }

        await _db.Entry(user).Reference(u => u.Role).LoadAsync(ct);
        await _db.Entry(user).Reference(u => u.Language).LoadAsync(ct);

        return await IssueSessionAsync(user, familyId: Guid.NewGuid(), ct);
    }

    public async Task<UserInfo> GetCurrentUserAsync(int userId, CancellationToken ct = default)
    {
        var user = await _db.Users
            .Include(u => u.Role)
            .Include(u => u.Language)
            .FirstOrDefaultAsync(u => u.Id == userId, ct)
            ?? throw new InvalidCredentialsException();

        var perms = await GetEffectivePermissionsAsync(user.RoleId, ct);
        return new UserInfo(user.Id, user.Username, user.Role.Name, user.Language.Code, perms);
    }

    // ===== Refresh tokens (B8) =====

    public async Task<AuthSession> RefreshAsync(string refreshToken, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(refreshToken) || refreshToken.Length > 200)
            throw new RefreshTokenInvalidException();

        var now = DateTime.UtcNow;
        var hash = HashToken(refreshToken);
        var stored = await _db.RefreshTokens.FirstOrDefaultAsync(t => t.TokenHash == hash, ct)
                     ?? throw new RefreshTokenInvalidException();

        if (stored.RevokedAtUtc is { } revokedAt)
        {
            // Dos pestañas refrescando a la vez: la segunda llega con el token que la primera acaba
            // de rotar. Dentro de la ventana de gracia se le emite otro de la misma familia.
            var benignRace = stored.ReplacedByHash is not null && now - revokedAt <= RefreshReuseGrace;
            if (!benignRace)
            {
                await RevokeFamilyAsync(stored.FamilyId, now, ct);
                if (stored.ReplacedByHash is not null)
                {
                    // Reuso de un token ya rotado = robo probable: se cortan TODAS las sesiones.
                    await _db.Users.Where(u => u.Id == stored.UserId)
                        .ExecuteUpdateAsync(s => s.SetProperty(u => u.SecurityStamp, _ => Guid.NewGuid().ToString("N")), ct);
                    TokenSecurityValidator.Invalidate(_cache, stored.UserId);
                    await AuditAsync("REFRESH_REUSE token rotado reutilizado: se revocaron todas las sesiones", stored.UserId, ct);
                }
                throw new RefreshTokenInvalidException();
            }
        }

        if (stored.ExpiresAtUtc <= now) throw new RefreshTokenInvalidException();

        var user = await _db.Users
            .Include(u => u.Role)
            .Include(u => u.Language)
            .FirstOrDefaultAsync(u => u.Id == stored.UserId, ct);

        // Bloqueo, cambio de rol o de password rotan el SecurityStamp: el refresh emitido antes muere.
        if (user is null || user.IsBlocked || !string.Equals(user.SecurityStamp, stored.SecurityStamp, StringComparison.Ordinal))
        {
            await RevokeFamilyAsync(stored.FamilyId, now, ct);
            throw new RefreshTokenInvalidException();
        }

        var session = await IssueSessionAsync(user, stored.FamilyId, ct, rotate: stored);
        return session;
    }

    public async Task LogoutAsync(string? refreshToken, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(refreshToken) || refreshToken.Length > 200) return;
        var hash = HashToken(refreshToken);
        var stored = await _db.RefreshTokens.AsNoTracking().FirstOrDefaultAsync(t => t.TokenHash == hash, ct);
        if (stored is null) return;
        await RevokeFamilyAsync(stored.FamilyId, DateTime.UtcNow, ct);
        await AuditAsync("LOGOUT sesion cerrada (refresh revocado)", stored.UserId, ct);
    }

    /// <summary>Emite JWT + refresh nuevo (y revoca <paramref name="rotate"/> si viene). Guarda los cambios pendientes.</summary>
    private async Task<AuthSession> IssueSessionAsync(AppUser user, Guid familyId, CancellationToken ct, RefreshToken? rotate = null)
    {
        var perms = await GetEffectivePermissionsAsync(user.RoleId, ct);
        var (token, expires) = _jwt.Generate(user.Id, user.Username, user.Role.Name, user.SecurityStamp, perms);
        var info = new UserInfo(user.Id, user.Username, user.Role.Name, user.Language.Code, perms);

        var raw = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var hash = HashToken(raw);
        var refreshExpires = DateTime.UtcNow.AddDays(Math.Max(1, _jwtOptions.RefreshTokenDays));

        rotate?.Revoke(DateTime.UtcNow, hash);
        _db.RefreshTokens.Add(new RefreshToken(user.Id, hash, familyId, user.SecurityStamp, refreshExpires,
            _http.HttpContext?.Connection.RemoteIpAddress?.ToString()));
        await _db.SaveChangesAsync(ct);

        return new AuthSession(new AuthResponse(token, expires, info), raw, refreshExpires);
    }

    private async Task RevokeFamilyAsync(Guid familyId, DateTime nowUtc, CancellationToken ct)
        => await _db.RefreshTokens
            .Where(t => t.FamilyId == familyId && t.RevokedAtUtc == null)
            .ExecuteUpdateAsync(s => s.SetProperty(t => t.RevokedAtUtc, _ => nowUtc), ct);

    /// <summary>Higiene: los refresh vencidos hace mas de 7 dias no sirven ni para auditoria.</summary>
    private async Task PurgeOldRefreshTokensAsync(int userId, CancellationToken ct)
    {
        var limit = DateTime.UtcNow.AddDays(-7);
        await _db.RefreshTokens.Where(t => t.UserId == userId && t.ExpiresAtUtc < limit).ExecuteDeleteAsync(ct);
    }

    internal static string HashToken(string raw) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(raw)));

    /// <summary>
    /// A9: el contador se incrementa en la BD con un UPDATE atomico. Antes se leia, se sumaba en
    /// memoria y se guardaba: 20 intentos en paralelo contaban como 1 y el lockout nunca saltaba.
    /// Misma regla que <see cref="AppUser.RegisterFailedLogin"/> (si la ventana vencio, arranca de 1).
    /// </summary>
    private async Task<(int Attempts, DateTime? LockoutEnd)> RegisterFailedLoginAtomicallyAsync(int userId, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var windowEnd = now.Add(AppUser.LockoutWindow);
        await _db.Users.Where(u => u.Id == userId).ExecuteUpdateAsync(s => s
            .SetProperty(u => u.FailedLoginAttempts,
                u => u.LockoutEndUtc != null && u.LockoutEndUtc <= now ? 1 : u.FailedLoginAttempts + 1)
            .SetProperty(u => u.LockoutEndUtc, _ => windowEnd)
            .SetProperty(u => u.UpdatedAtUtc, _ => now), ct);

        var state = await _db.Users.AsNoTracking()
            .Where(u => u.Id == userId)
            .Select(u => new { u.FailedLoginAttempts, u.LockoutEndUtc })
            .FirstAsync(ct);
        return (state.FailedLoginAttempts, state.LockoutEndUtc);
    }

    private static bool IsUniqueViolation(DbUpdateException ex)
        => ex.InnerException is SqlException { Number: 2601 or 2627 };

    private async Task<IReadOnlyCollection<string>> GetEffectivePermissionsAsync(int roleId, CancellationToken ct)
    {
        // Permisos del rol + roles padre (jerarquia Composite), misma logica que el panel admin.
        var graph = await RoleGraph.LoadAsync(_db, ct);
        return graph.EffectivePermissions(roleId).Order(StringComparer.Ordinal).ToList();
    }

    private void BurnHashCycles(string password)
    {
        _decoyHash ??= _hasher.HashPassword(DecoyUser, Guid.NewGuid().ToString("N"));
        _hasher.VerifyHashedPassword(DecoyUser, _decoyHash, password);
    }

    // ===== Bitacora de eventos de autenticacion (M-8) =====

    /// <summary>Normaliza texto que viene del cliente antes de guardarlo en la bitacora.</summary>
    private static string Sanitize(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "-";
        var clean = new string(value.Where(c => !char.IsControl(c)).ToArray());
        return clean.Length > 60 ? clean[..60] : clean;
    }

    private void AddAudit(string message, int? userId)
    {
        var ctx = _http.HttpContext;
        var ip = ctx?.Connection.RemoteIpAddress?.ToString() ?? "-";
        var agent = ctx?.Request.Headers["User-Agent"].ToString();
        if (string.IsNullOrWhiteSpace(agent)) agent = "-";
        if (agent.Length > 120) agent = agent[..120];

        var full = $"{message} ip={ip} ua={agent}";
        if (full.Length > 500) full = full[..500];

        _db.AuditLogs.Add(new AuditLog(AuditModule, full, userId));
    }

    private async Task AuditAsync(string message, int? userId, CancellationToken ct)
    {
        AddAudit(message, userId);
        await _db.SaveChangesAsync(ct);
    }
}
