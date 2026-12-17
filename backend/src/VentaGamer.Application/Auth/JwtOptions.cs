namespace VentaGamer.Application.Auth;

public class JwtOptions
{
    public const string SectionName = "Jwt";

    /// <summary>Largo minimo de la clave HMAC-SHA256 (32 bytes = 256 bits).</summary>
    public const int MinSigningKeyLength = 32;

    public string Issuer { get; set; } = default!;
    public string Audience { get; set; } = default!;
    public string SigningKey { get; set; } = default!;
    public int AccessTokenMinutes { get; set; } = 30;

    /// <summary>Vida del refresh token (cookie HttpOnly). Cada uso lo rota.</summary>
    public int RefreshTokenDays { get; set; } = 14;
}
