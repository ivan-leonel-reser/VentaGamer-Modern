using VentaGamer.Api.Http;
using System.Security.Claims;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;
using VentaGamer.Api.Errors;
using VentaGamer.Api.Hubs;
using VentaGamer.Api.Integration;
using VentaGamer.Api.OpenApi;
using VentaGamer.Application.Auth;
using VentaGamer.Infrastructure;
using VentaGamer.Infrastructure.Auth;
using VentaGamer.Infrastructure.Persistence;
using VentaGamer.Infrastructure.Persistence.Seed;

var builder = WebApplication.CreateBuilder(args);

const string CorsPolicyName = "FrontendDev";

var corsOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>()
                  ?? new[] { "http://localhost:5173", "http://localhost:8080" };

builder.Services.AddCors(options =>
{
    options.AddPolicy(CorsPolicyName, policy =>
    {
        policy.WithOrigins(corsOrigins)
              .AllowAnyHeader()
              .AllowAnyMethod()
              .AllowCredentials()
              // Headers de respuesta que el frontend necesita leer (paginacion, ETag, idempotencia).
              .WithExposedHeaders("ETag", "Link", "X-Total-Count", "Idempotent-Replayed", "Retry-After", "Location");
    });
});

// Detras del nginx del compose el request llega desde la IP del contenedor proxy: sin
// UseForwardedHeaders todos los clientes compartirian una sola particion de rate limit (A-4).
// Etapa 13 (A2): antes se vaciaban KnownNetworks/KnownProxies y se aceptaba X-Forwarded-For de
// CUALQUIER origen, asi que un cliente que llegaba directo al :5050 elegia su propia IP y salia
// del rate limit. Ahora solo se confia en loopback y en redes privadas (la red de Docker), o en
// las que se configuren en ReverseProxy:KnownNetworks; y el puerto del backend se publica solo
// en 127.0.0.1 (ver docker-compose.yml).
var trustedProxyNetworks = builder.Configuration.GetSection("ReverseProxy:KnownNetworks").Get<string[]>()
                           ?? ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"];
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.ForwardLimit = 1; // un solo salto: el nginx propio
    foreach (var cidr in trustedProxyNetworks)
        options.KnownIPNetworks.Add(System.Net.IPNetwork.Parse(cidr));
});

// C1: errores uniformes en ProblemDetails (RFC 9457) para toda la API.
builder.Services.AddProblemDetails(o => o.CustomizeProblemDetails = ApiProblems.Customize);
builder.Services.AddExceptionHandler<GlobalExceptionHandler>();

builder.Services.AddInfrastructure(builder.Configuration, builder.Environment.IsDevelopment());

var jwtSection = builder.Configuration.GetSection(JwtOptions.SectionName);
var jwtOpts = jwtSection.Get<JwtOptions>()
              ?? throw new InvalidOperationException("Seccion de configuracion 'Jwt' ausente.");

// Fail-closed explicito: sin clave (o con una clave corta) la app no arranca. Nunca hay default.
if (string.IsNullOrWhiteSpace(jwtOpts.SigningKey))
    throw new InvalidOperationException(
        "Jwt:SigningKey no configurada. Definila por user-secrets (dev) o por la variable de " +
        "entorno Jwt__SigningKey (prod). No existe valor por defecto a proposito.");

if (Encoding.UTF8.GetByteCount(jwtOpts.SigningKey) < JwtOptions.MinSigningKeyLength)
    throw new InvalidOperationException(
        $"Jwt:SigningKey debe tener al menos {JwtOptions.MinSigningKeyLength} bytes para HMAC-SHA256.");

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(opts =>
    {
        opts.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = jwtOpts.Issuer,
            ValidateAudience = true,
            ValidAudience = jwtOpts.Audience,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtOpts.SigningKey)),
            // Algoritmo explicito: cierra cualquier intento de confusion de algoritmo.
            ValidAlgorithms = new[] { SecurityAlgorithms.HmacSha256 },
            ClockSkew = TimeSpan.FromSeconds(30),
        };

        opts.Events = new JwtBearerEvents
        {
            // El WebSocket puro no puede mandar Authorization header. Se acepta ?access_token=
            // SOLO para el path del hub y solo si no vino el header (M-2). nginx no loguea
            // la query string de /hubs/ (ver frontend/nginx.conf).
            OnMessageReceived = ctx =>
            {
                if (!ctx.HttpContext.Request.Path.StartsWithSegments("/hubs"))
                    return Task.CompletedTask;

                if (!string.IsNullOrEmpty(ctx.Request.Headers.Authorization))
                    return Task.CompletedTask;

                var token = ctx.Request.Query["access_token"];
                if (!string.IsNullOrEmpty(token))
                    ctx.Token = token;

                return Task.CompletedTask;
            },

            // Revocacion efectiva (A-2): el claim security_stamp se compara contra la BD.
            // Si el usuario fue bloqueado, le cambiaron el rol o la password, el token muere.
            OnTokenValidated = async ctx =>
            {
                var validator = ctx.HttpContext.RequestServices.GetRequiredService<TokenSecurityValidator>();

                var idClaim = ctx.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
                var stamp = ctx.Principal?.FindFirstValue(JwtTokenService.SecurityStampClaim);

                if (!int.TryParse(idClaim, out var userId) ||
                    !await validator.IsTokenStillValidAsync(userId, stamp, ctx.HttpContext.RequestAborted))
                {
                    ctx.Fail("token_revocado");
                }
            }
        };
    });

// Unidad 3: SOAP B2B + gRPC (puerto h2c propio). Registra tambien el IRealtimeNotifier
// (SignalR decorado para alimentar el stream gRPC de stock).
builder.AddB2BIntegration();
builder.Services.AddSignalR(o =>
{
    // Mensajes del chat: 2000 caracteres de texto + overhead. 32 KB alcanza y corta abusos.
    o.MaximumReceiveMessageSize = 32 * 1024;
    o.EnableDetailedErrors = builder.Environment.IsDevelopment();
});

// Rate limiting: 60 req/min global + 5/min en endpoints sensibles de auth.
// Requiere UseForwardedHeaders antes de UseRateLimiter para particionar por IP real (A-4).
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.OnRejected = async (ctx, ct) =>
    {
        var retryAfter = ctx.Lease.TryGetMetadata(MetadataName.RetryAfter, out var wait) ? (int)Math.Ceiling(wait.TotalSeconds) : 60;
        ctx.HttpContext.Response.Headers.RetryAfter = retryAfter.ToString(System.Globalization.CultureInfo.InvariantCulture);
        await ApiProblems.WriteAsync(ctx.HttpContext, StatusCodes.Status429TooManyRequests, "demasiadas_solicitudes",
            $"Hiciste demasiadas solicitudes. Proba de nuevo en {retryAfter} segundos.",
            new Dictionary<string, object?> { ["retryAfterSeconds"] = retryAfter });
    };

    // Configurable (RateLimit__GlobalPermitPerMinute; las pruebas de carga lo relajan). 300 por IP:
    // la SPA hace varias llamadas por pantalla (sesion, carrito, avisos, datos) y con 60 navegar
    // rapido o recargar unas veces daba 429 en todo el sitio.
    var globalPermits = Math.Max(1, builder.Configuration.GetValue("RateLimit:GlobalPermitPerMinute", 300));
    options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(ctx =>
        RateLimitPartition.GetFixedWindowLimiter(
            ClientKey(ctx),
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = globalPermits,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
            }));

    // Particion por IP + path: login y register no se comen la cuota entre si, y el
    // anti-fuerza-bruta por cuenta lo cubre el lockout temporal de AppUser (A-3).
    options.AddPolicy("auth", ctx =>
        RateLimitPartition.GetFixedWindowLimiter(
            $"auth|{ClientKey(ctx)}|{ctx.Request.Path}",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 5,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
            }));

    // Renovacion de sesion: cada carga de pagina (F5, pestana nueva) la usa una vez. Con el
    // limite del login (5/min) recargar 5 veces cerraba la sesion. No admite fuerza bruta: el
    // refresh es una cookie HttpOnly opaca, rotativa y con deteccion de reuso.
    options.AddPolicy("auth-refresh", ctx =>
        RateLimitPartition.GetFixedWindowLimiter(
            $"auth-refresh|{ClientKey(ctx)}",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 60,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
            }));

    // CPU-bound (optimizador exacto): pocas por IP y, como mucho, 2 corriendo a la vez en todo
    // el servidor; si no, unos pocos clientes ocupan todos los nucleos (U7).
    options.AddPolicy("heavy", ctx =>
        RateLimitPartition.GetFixedWindowLimiter(
            $"heavy|{ClientKey(ctx)}",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 10,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
            }));

    static string ClientKey(HttpContext ctx) => ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown";
});

builder.Services.AddAuthorization(options =>
{
    // Una policy por permiso del catalogo (fuente unica: PermissionCatalog).
    foreach (var p in PermissionCatalog.Codes)
        options.AddPolicy(p, b => b.RequireClaim("permission", p));
});

builder.Services.AddRouting(o => o.LowercaseUrls = true);
builder.Services.AddControllers(o => o.Conventions.Add(new ApiVersioningSetup.VersionedRouteConvention()));
builder.Services.AddVentaGamerApiVersioning();
// OpenAPI nativo de .NET 10 (reemplaza a Swashbuckle.SwaggerGen): el documento sale de
// /openapi/v1.json y alimenta tanto el Swagger UI como la generacion de tipos del frontend.
builder.Services.AddOpenApi("v1", options =>
{
    options.AddDocumentTransformer<BearerSecuritySchemeTransformer>();
    options.AddDocumentTransformer<ApiVersioningSetup.OnlyVersionedPathsTransformer>();
});

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    var logger = scope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger("DbSeeder");
    var hasher = scope.ServiceProvider.GetRequiredService<Microsoft.AspNetCore.Identity.IPasswordHasher<VentaGamer.Domain.Entities.AppUser>>();

    // Los usuarios demo (con passwords conocidas) solo existen en Development (M-6), salvo que se
    // pidan explicitamente con Seed:DemoUsers=true (entrega academica / demo local con Docker).
    await DbSeeder.SeedAsync(
        db, logger, hasher,
        seedDemoUsers: app.Environment.IsDevelopment() || builder.Configuration.GetValue<bool>("Seed:DemoUsers"),
        adminPassword: builder.Configuration["Seed:AdminPassword"]);
}

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseSwaggerUI(c =>
    {
        c.SwaggerEndpoint("/openapi/v1.json", "VentaGamer API v1");
        c.RoutePrefix = "swagger";
    });
}

// Primero de todo: reescribe RemoteIpAddress/Scheme con lo que informa el proxy.
app.UseForwardedHeaders();

// C1: excepciones -> ProblemDetails; 401/403/404/405 sin cuerpo -> ProblemDetails.
app.UseExceptionHandler();
app.UseStatusCodePages();

// HSTS + redirect a HTTPS solo cuando hay terminacion TLS delante (M-3).
// Con el compose actual nginx escucha en :80, asi que el flag arranca apagado:
// prenderlo sin TLS deja la app en un loop de redirects.
if (!app.Environment.IsDevelopment() && builder.Configuration.GetValue("Security:EnforceHttps", false))
{
    app.UseHsts();
    app.UseHttpsRedirection();
}

app.UseCors(CorsPolicyName);
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();
// CloseOnAuthenticationExpiration (A3): cuando vence el JWT con el que se abrio el socket, el
// servidor corta la conexion; el cliente reconecta con un token nuevo (refresh).
app.MapHub<AiChatHub>("/hubs/ai", o => o.CloseOnAuthenticationExpiration = true).DisableRateLimiting();
app.MapHub<LiveHub>("/hubs/live", o => o.CloseOnAuthenticationExpiration = true).DisableRateLimiting();
app.MapB2BIntegration();

app.Run();

// Expone el punto de entrada a WebApplicationFactory<Program> (tests de integracion).
public partial class Program;
