using System.Security.Claims;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using VentaGamer.Api.Hubs;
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
              .AllowCredentials();
    });
});

// Detras del nginx del compose el request llega desde la IP del contenedor proxy: sin esto
// TODOS los clientes comparten una sola particion de rate limit (A-4). Las listas de proxies
// conocidos se vacian porque la IP del contenedor de Docker es dinamica; el unico que puede
// llegar al backend es el proxy de la red interna (el puerto no se publica al exterior).
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownNetworks.Clear();
    options.KnownProxies.Clear();
});

builder.Services.AddInfrastructure(builder.Configuration);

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

builder.Services.AddSignalR();

// Rate limiting: 60 req/min global + 5/min en endpoints sensibles de auth.
// Requiere UseForwardedHeaders antes de UseRateLimiter para particionar por IP real (A-4).
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

    options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(ctx =>
        RateLimitPartition.GetFixedWindowLimiter(
            ClientKey(ctx),
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 60,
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

    static string ClientKey(HttpContext ctx) => ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown";
});

builder.Services.AddAuthorization(options =>
{
    // Una policy por permiso del catalogo
    string[] perms = {
        "products.read","products.write","cart.use","orders.read.own","orders.read.all",
        "users.register","roles.read","roles.write","audit.read","backup.manage",
        "integrity.check","profile.read","chat.use"
    };
    foreach (var p in perms)
        options.AddPolicy(p, b => b.RequireClaim("permission", p));
});

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
{
    c.SwaggerDoc("v1", new OpenApiInfo { Title = "VentaGamer API", Version = "v1" });

    var jwtScheme = new OpenApiSecurityScheme
    {
        Name = "Authorization",
        In = ParameterLocation.Header,
        Type = SecuritySchemeType.Http,
        Scheme = "bearer",
        BearerFormat = "JWT",
        Description = "Pegá el JWT (sin 'Bearer ').",
        Reference = new OpenApiReference { Id = JwtBearerDefaults.AuthenticationScheme, Type = ReferenceType.SecurityScheme }
    };
    c.AddSecurityDefinition(JwtBearerDefaults.AuthenticationScheme, jwtScheme);
    c.AddSecurityRequirement(new OpenApiSecurityRequirement
    {
        { jwtScheme, Array.Empty<string>() }
    });
});

var app = builder.Build();

using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    var logger = scope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger("DbSeeder");
    var hasher = scope.ServiceProvider.GetRequiredService<Microsoft.AspNetCore.Identity.IPasswordHasher<VentaGamer.Domain.Entities.AppUser>>();

    // Los usuarios demo (con passwords conocidas) solo existen en Development (M-6).
    await DbSeeder.SeedAsync(
        db, logger, hasher,
        seedDemoUsers: app.Environment.IsDevelopment(),
        adminPassword: builder.Configuration["Seed:AdminPassword"]);
}

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI(c =>
    {
        c.SwaggerEndpoint("/swagger/v1/swagger.json", "VentaGamer API v1");
        c.RoutePrefix = "swagger";
    });
}

// Primero de todo: reescribe RemoteIpAddress/Scheme con lo que informa el proxy.
app.UseForwardedHeaders();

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
app.MapHub<AiChatHub>("/hubs/ai").DisableRateLimiting();

app.Run();
