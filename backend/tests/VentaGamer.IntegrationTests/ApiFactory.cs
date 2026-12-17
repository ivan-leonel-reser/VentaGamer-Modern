using System.Diagnostics;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Testcontainers.MsSql;
using VentaGamer.Application.Auth;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.IntegrationTests;

/// <summary>
/// Un SQL Server en contenedor + la API levantada en memoria, compartidos por toda la coleccion
/// (en Apple Silicon la imagen corre con Rosetta y tarda en arrancar: se paga una sola vez).
/// Si no hay Docker, <see cref="SkipReason"/> queda cargado y cada test se saltea limpio.
/// </summary>
public sealed class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    /// <summary>Misma imagen que el servicio sqlserver de docker-compose.yml.</summary>
    public const string SqlImage = "mcr.microsoft.com/mssql/server:2022-latest";

    // Claves de prueba generadas por corrida: nada de secretos en el repo.
    public static readonly string AdminPassword = "Adm-" + Convert.ToHexString(RandomNumberGenerator.GetBytes(12));
    private static readonly string JwtKey = Convert.ToHexString(RandomNumberGenerator.GetBytes(48));
    private static readonly string HmacKey = Convert.ToHexString(RandomNumberGenerator.GetBytes(48));

    private MsSqlContainer? _sql;
    private string? _connectionString;

    public string? SkipReason { get; private set; }

    public TimeSpan StartupTime { get; private set; }

    public async ValueTask InitializeAsync()
    {
        var sw = Stopwatch.StartNew();
        try
        {
            _sql = new MsSqlBuilder(SqlImage).Build();
            using var cts = new CancellationTokenSource(TimeSpan.FromMinutes(6));
            await _sql.StartAsync(cts.Token);
        }
        catch (Exception ex) when (IsDockerUnavailable(ex))
        {
            SkipReason = $"Docker no esta disponible: se saltean las pruebas de integracion ({ex.GetType().Name})";
            return;
        }

        // La base de master no: una propia, que EF crea con las migraciones al arrancar la API.
        _connectionString = new SqlConnectionStringBuilder(_sql.GetConnectionString())
        {
            InitialCatalog = "VentaGamerIntegration",
            TrustServerCertificate = true,
        }.ConnectionString;

        // Por variables de entorno ademas de por configuracion en memoria: Program.cs lee la
        // configuracion antes de Build() y asi no depende del orden en que la factory la inyecta.
        foreach (var (key, value) in Settings())
            Environment.SetEnvironmentVariable(key.Replace(":", "__", StringComparison.Ordinal), value);

        // Fuerza el arranque (migraciones + seed) aca, asi el primer test no paga el tiempo.
        _ = Server;
        StartupTime = sw.Elapsed;
    }

    private Dictionary<string, string?> Settings() => new()
    {
        ["ConnectionStrings:Default"] = _connectionString,
        ["Jwt:SigningKey"] = JwtKey,
        ["Maintenance:HmacKey"] = HmacKey,
        ["Seed:AdminPassword"] = AdminPassword,
        ["RateLimit:GlobalPermitPerMinute"] = "100000",
        ["RabbitMq:Enabled"] = "false",
        ["Maintenance:BackupDirectory"] = Path.Combine(Path.GetTempPath(), "vg-integration-backups"),
    };

    private static bool IsDockerUnavailable(Exception ex)
    {
        for (var e = ex; e is not null; e = e.InnerException)
        {
            var name = e.GetType().Name;
            if (name.Contains("DockerUnavailable", StringComparison.Ordinal)
                || name.Contains("DockerConfigurationException", StringComparison.Ordinal)
                || e is HttpRequestException or System.Net.Sockets.SocketException)
                return true;
        }
        return false;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        // Ni Development (user-secrets y la BD de desarrollo) ni Production: un entorno propio.
        builder.UseEnvironment("Testing");
        builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(Settings()));
    }

    public new async ValueTask DisposeAsync()
    {
        await base.DisposeAsync();
        if (_sql is not null) await _sql.DisposeAsync();
    }

    // ------------------------------------------------------------------ helpers para los tests

    public void SkipIfNoDocker() => Assert.SkipWhen(SkipReason is not null, SkipReason ?? "");

    public const string TestPassword = "Clave-de-prueba-123";

    public static string NewUsername(string prefix) => $"{prefix}{Random.Shared.Next(100_000, 999_999)}";

    /// <summary>
    /// Usuario nuevo (rol User, el mismo servicio que el alta publica) y cliente HTTP con su token.
    /// Va directo a <see cref="IAuthService"/>: /api/auth/register tiene un limite de 5 por minuto
    /// por cliente y cada test necesita su propio usuario. El endpoint se prueba aparte.
    /// </summary>
    public async Task<(HttpClient Client, AuthResponse Auth)> RegisterAsync(string prefix)
    {
        using var scope = Services.CreateScope();
        var auth = scope.ServiceProvider.GetRequiredService<IAuthService>();
        var session = await auth.RegisterAsync(new RegisterRequest(NewUsername(prefix), TestPassword));
        return (Authorized(session.Response.AccessToken), session.Response);
    }

    public async Task<HttpClient> LoginAdminAsync()
    {
        var anon = CreateClient();
        var res = await anon.PostAsJsonAsync("/api/auth/login", new { username = "admin", password = AdminPassword });
        Assert.True(res.IsSuccessStatusCode, $"login admin: {(int)res.StatusCode} {await res.Content.ReadAsStringAsync()}");
        var auth = (await res.Content.ReadFromJsonAsync<AuthResponse>())!;
        return Authorized(auth.AccessToken);
    }

    private HttpClient Authorized(string token)
    {
        var c = CreateClient();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return c;
    }

    /// <summary>Un producto activo con stock de sobra (los componentes del catalogo seedeado).</summary>
    public async Task<int> ProductWithStockAsync(int minStock = 100)
    {
        using var scope = Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var id = await db.Products.Where(p => p.IsActive && p.Stock >= minStock).OrderBy(p => p.Id).Select(p => p.Id).FirstOrDefaultAsync();
        if (id == 0)
        {
            // Si el seed no dejo ninguno con tanto stock, se le carga a uno.
            var p = await db.Products.Where(x => x.IsActive).OrderBy(x => x.Id).FirstAsync();
            p.AdjustStock(minStock);
            await db.SaveChangesAsync();
            id = p.Id;
        }
        return id;
    }
}

[CollectionDefinition(Name)]
public sealed class ApiFixtureGroup : ICollectionFixture<ApiFactory>
{
    public const string Name = "api";
}
