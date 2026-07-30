using VentaGamer.Domain.Common;

namespace VentaGamer.Domain.Entities;

public class AppUser : EntityBase
{
    /// <summary>Intentos fallidos consecutivos antes de aplicar el lockout temporal.</summary>
    public const int MaxFailedAttempts = 5;

    /// <summary>
    /// Duracion de la ventana de intentos fallidos y del bloqueo temporal que se aplica
    /// cuando esa ventana se agota.
    /// </summary>
    public static readonly TimeSpan LockoutWindow = TimeSpan.FromMinutes(15);

    public string Username { get; private set; } = default!;
    public string PasswordHash { get; private set; } = default!;

    /// <summary>Bloqueo administrativo manual (solo lo pone/saca un admin). No expira.</summary>
    public bool IsBlocked { get; private set; }

    public int FailedLoginAttempts { get; private set; }

    /// <summary>
    /// Fin de la ventana de intentos fallidos. Cuando <see cref="FailedLoginAttempts"/> llega a
    /// <see cref="MaxFailedAttempts"/> esta misma marca pasa a ser el fin del bloqueo temporal.
    /// Es automatico y se auto-libera: nada que ver con <see cref="IsBlocked"/>.
    /// </summary>
    public DateTime? LockoutEndUtc { get; private set; }

    public DateTime? LastLoginUtc { get; private set; }

    /// <summary>
    /// Marca de version de sesion. Va como claim en el JWT y se revalida en cada request:
    /// al cambiarla, todos los tokens emitidos antes quedan invalidos.
    /// </summary>
    public string SecurityStamp { get; private set; } = NewStamp();

    public int LanguageId { get; private set; }
    public Language Language { get; private set; } = default!;

    public int RoleId { get; private set; }
    public Role Role { get; private set; } = default!;

    private AppUser() { }

    public AppUser(string username, string passwordHash, int roleId, int languageId)
    {
        Username = username;
        PasswordHash = passwordHash;
        RoleId = roleId;
        LanguageId = languageId;
        SecurityStamp = NewStamp();
    }

    public void ChangePassword(string newHash)
    {
        PasswordHash = newHash;
        RefreshSecurityStamp();
        UpdatedAtUtc = DateTime.UtcNow;
    }

    public void ChangeLanguage(int languageId)
    {
        LanguageId = languageId;
        UpdatedAtUtc = DateTime.UtcNow;
    }

    public void ChangeRole(int roleId)
    {
        RoleId = roleId;
        RefreshSecurityStamp();
        UpdatedAtUtc = DateTime.UtcNow;
    }

    /// <summary>Invalida todos los JWT emitidos hasta ahora para este usuario.</summary>
    public void RefreshSecurityStamp() => SecurityStamp = NewStamp();

    public void Block()
    {
        IsBlocked = true;
        RefreshSecurityStamp();
        UpdatedAtUtc = DateTime.UtcNow;
    }

    public void Unblock()
    {
        IsBlocked = false;
        FailedLoginAttempts = 0;
        LockoutEndUtc = null;
        RefreshSecurityStamp();
        UpdatedAtUtc = DateTime.UtcNow;
    }

    public void RegisterSuccessfulLogin()
    {
        FailedLoginAttempts = 0;
        LockoutEndUtc = null;
        LastLoginUtc = DateTime.UtcNow;
    }

    /// <summary>
    /// Suma un intento fallido. La ventana se extiende con cada intento; al llegar a
    /// <see cref="MaxFailedAttempts"/> la cuenta queda bloqueada hasta <see cref="LockoutEndUtc"/>.
    /// Si la ventana anterior ya vencio, el contador arranca de cero.
    /// </summary>
    public void RegisterFailedLogin()
    {
        var now = DateTime.UtcNow;

        if (LockoutEndUtc is { } end && end <= now)
        {
            FailedLoginAttempts = 0;
            LockoutEndUtc = null;
        }

        FailedLoginAttempts++;
        LockoutEndUtc = now.Add(LockoutWindow);
        UpdatedAtUtc = now;
    }

    /// <summary>Bloqueo automatico y temporal por fuerza bruta (se libera solo).</summary>
    public bool IsLockedOut(DateTime nowUtc)
        => FailedLoginAttempts >= MaxFailedAttempts && LockoutEndUtc is { } end && end > nowUtc;

    private static string NewStamp() => Guid.NewGuid().ToString("N");
}
