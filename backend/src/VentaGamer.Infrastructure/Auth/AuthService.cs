using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using VentaGamer.Application.Auth;
using VentaGamer.Domain.Entities;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Auth;

public class AuthService : IAuthService
{
    /// <summary>Rol unico del registro publico. No es configurable a proposito (ver C-1).</summary>
    private const string PublicRegistrationRole = "User";

    private const string AuditModule = "Auth";

    private readonly AppDbContext _db;
    private readonly IPasswordHasher<AppUser> _hasher;
    private readonly JwtTokenService _jwt;
    private readonly IHttpContextAccessor _http;

    // Hash señuelo: se verifica cuando el usuario no existe para que el costo (y el tiempo)
    // de un login fallido sea el mismo exista o no la cuenta.
    private static readonly AppUser DecoyUser = new("__decoy__", "", 0, 0);
    private static string? _decoyHash;

    public AuthService(AppDbContext db, IPasswordHasher<AppUser> hasher, JwtTokenService jwt, IHttpContextAccessor http)
    {
        _db = db;
        _hasher = hasher;
        _jwt = jwt;
        _http = http;
    }

    public async Task<AuthResponse> LoginAsync(LoginRequest request, CancellationToken ct = default)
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
            user.RegisterFailedLogin();
            var lockedNow = user.IsLockedOut(DateTime.UtcNow);
            AddAudit(lockedNow
                ? $"LOGIN_LOCKOUT {user.FailedLoginAttempts} intentos fallidos, bloqueo temporal hasta {user.LockoutEndUtc:O}"
                : $"LOGIN_FAIL password incorrecta (intento {user.FailedLoginAttempts})", user.Id);
            await _db.SaveChangesAsync(ct);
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
        await _db.SaveChangesAsync(ct);

        return await BuildResponseAsync(user, ct);
    }

    public async Task<AuthResponse> RegisterAsync(RegisterRequest request, CancellationToken ct = default)
    {
        if (await _db.Users.AnyAsync(u => u.Username == request.Username, ct))
            throw new UsernameAlreadyExistsException(request.Username);

        // El rol NO viene del cliente: el alta publica siempre es "User".
        var role = await _db.Roles.FirstOrDefaultAsync(r => r.Name == PublicRegistrationRole, ct)
                   ?? throw new InvalidOperationException($"Rol '{PublicRegistrationRole}' no existe");

        var langCode = string.IsNullOrWhiteSpace(request.LanguageCode) ? "es" : request.LanguageCode;
        var lang = await _db.Languages.FirstOrDefaultAsync(l => l.Code == langCode, ct)
                   ?? throw new InvalidOperationException($"Idioma '{langCode}' no existe");

        var user = new AppUser(request.Username, "", role.Id, lang.Id);
        user.ChangePassword(_hasher.HashPassword(user, request.Password));

        _db.Users.Add(user);
        AddAudit($"REGISTER alta publica '{Sanitize(user.Username)}' (rol {PublicRegistrationRole})", null);
        await _db.SaveChangesAsync(ct);

        await _db.Entry(user).Reference(u => u.Role).LoadAsync(ct);
        await _db.Entry(user).Reference(u => u.Language).LoadAsync(ct);

        return await BuildResponseAsync(user, ct);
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

    private async Task<AuthResponse> BuildResponseAsync(AppUser user, CancellationToken ct)
    {
        var perms = await GetEffectivePermissionsAsync(user.RoleId, ct);
        var (token, expires) = _jwt.Generate(user.Id, user.Username, user.Role.Name, user.SecurityStamp, perms);
        var info = new UserInfo(user.Id, user.Username, user.Role.Name, user.Language.Code, perms);
        return new AuthResponse(token, expires, info);
    }

    private async Task<IReadOnlyCollection<string>> GetEffectivePermissionsAsync(int roleId, CancellationToken ct)
    {
        // Recoge permisos del rol + roles padre (jerarquia Composite)
        var roleIds = new HashSet<int> { roleId };
        var queue = new Queue<int>();
        queue.Enqueue(roleId);

        while (queue.Count > 0)
        {
            var current = queue.Dequeue();
            var parents = await _db.RoleHierarchies
                .Where(h => h.ChildRoleId == current)
                .Select(h => h.ParentRoleId)
                .ToListAsync(ct);

            foreach (var p in parents)
                if (roleIds.Add(p)) queue.Enqueue(p);
        }

        return await _db.RolePermissions
            .Where(rp => roleIds.Contains(rp.RoleId))
            .Select(rp => rp.Permission.Code)
            .Distinct()
            .ToListAsync(ct);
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
