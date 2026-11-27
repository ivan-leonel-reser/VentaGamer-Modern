using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using VentaGamer.Application.Abstractions;
using VentaGamer.Application.Auth;
using VentaGamer.Application.Admin;
using VentaGamer.Application.Audit;
using VentaGamer.Application.Maintenance;
using VentaGamer.Infrastructure.Audit;
using VentaGamer.Infrastructure.Maintenance;
using VentaGamer.Application.Carts;
using VentaGamer.Application.Compatibility;
using VentaGamer.Infrastructure.Admin;
using VentaGamer.Infrastructure.Compatibility;
using VentaGamer.Application.Orders;
using VentaGamer.Application.Products;
using VentaGamer.Infrastructure.Carts;
using VentaGamer.Infrastructure.Orders;
using VentaGamer.Infrastructure.Products;
using VentaGamer.Domain.Entities;
using VentaGamer.Application.Ai;
using VentaGamer.Application.Settings;
using VentaGamer.Infrastructure.Ai;
using VentaGamer.Infrastructure.Ai.Tools;
using VentaGamer.Infrastructure.Auth;
using VentaGamer.Infrastructure.Persistence;
using VentaGamer.Infrastructure.Settings;

namespace VentaGamer.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration,
        bool isDevelopment = false)
    {
        // Fail-closed: la connection string (con credenciales) NUNCA vive en el repo.
        // Dev: dotnet user-secrets set "ConnectionStrings:Default" "..."
        // Prod: variable de entorno ConnectionStrings__Default
        var connStr = configuration.GetConnectionString("Default")
            ?? throw new InvalidOperationException(
                "ConnectionStrings:Default no configurado. Definilo por user-secrets (dev) " +
                "o por la variable de entorno ConnectionStrings__Default (prod).");

        // Fail-closed (A1): sin Maintenance:HmacKey fuera de Development la app no arranca.
        services.AddSingleton(RowIntegrityKeyRing.FromConfiguration(configuration, isDevelopment));

        services.AddHttpContextAccessor();
        services.AddMemoryCache();
        services.AddSingleton<AuditSaveChangesInterceptor>();

        services.AddDbContext<AppDbContext>((sp, opts) =>
        {
            opts.UseSqlServer(connStr, sql =>
            {
                sql.MigrationsAssembly(typeof(AppDbContext).Assembly.FullName);
                sql.EnableRetryOnFailure(maxRetryCount: 3);
            });
            opts.AddInterceptors(sp.GetRequiredService<AuditSaveChangesInterceptor>());
        });

        services.AddScoped<IAppDbContext>(sp => sp.GetRequiredService<AppDbContext>());

        services.Configure<JwtOptions>(configuration.GetSection(JwtOptions.SectionName));
        services.AddSingleton<IPasswordHasher<AppUser>, PasswordHasher<AppUser>>();
        services.AddSingleton<JwtTokenService>();
        // Revalidacion del SecurityStamp por request (con cache corto) — ver A-2.
        services.AddScoped<TokenSecurityValidator>();
        services.AddScoped<IAuthService, AuthService>();
        services.AddScoped<IProductService, ProductService>();
        services.AddScoped<ICartService, CartService>();
        services.AddScoped<IOrderService, OrderService>();
        services.AddSingleton<OrderPdfGenerator>();
        // Motor de compatibilidad de componentes de PC. Lo consumen el carrito,
        // la pantalla /build y las tools del chatbot: una sola fuente de reglas.
        services.AddScoped<ICompatibilityService, CompatibilityService>();
        services.AddScoped<IComponentResolver, ComponentResolver>();
        services.AddScoped<IAdminService, AdminService>();
        services.AddScoped<IAuditService, AuditService>();
        services.AddScoped<IMaintenanceService, MaintenanceService>();

        services.AddScoped<ISystemSettingService, SystemSettingService>();

        // AI chat
        services.Configure<OllamaOptions>(configuration.GetSection(OllamaOptions.SectionName));
        // Allowlist anti-SSRF para la URL de Ollama (configurable por Ollama:AllowedHosts) — ver A-5.
        services.AddSingleton<OllamaUrlValidator>();
        var ollamaOpts = configuration.GetSection(OllamaOptions.SectionName).Get<OllamaOptions>() ?? new OllamaOptions();
        // Sin BaseAddress fijo: la URL se resuelve dinamicamente desde SystemSettings en cada request.
        services.AddHttpClient<OllamaClient>(c =>
        {
            c.Timeout = TimeSpan.FromSeconds(ollamaOpts.TimeoutSeconds);
        });
        services.AddScoped<IAiTool, BuscarProductosTool>();
        services.AddScoped<IAiTool, ConsultarStockTool>();
        services.AddScoped<IAiTool, ListarCategoriasTool>();
        services.AddScoped<IAiTool, MisPedidosTool>();
        services.AddScoped<IAiTool, DetallePedidoTool>();
        services.AddScoped<IAiTool, KpisAdminTool>();
        services.AddScoped<IAiTool, TopProductosTool>();
        services.AddScoped<IAiTool, PedidosRecientesTool>();
        services.AddScoped<IAiTool, ListarCapacidadesTool>();
        // Tools de armado de PC: delegan en ICompatibilityService, no reimplementan reglas.
        services.AddScoped<IAiTool, ArmarPcTool>();
        services.AddScoped<IAiTool, VerificarCompatibilidadTool>();
        services.AddScoped<IAiTool, BuscarCompatiblesTool>();
        services.AddScoped<IAiTool, ExplicarComponenteTool>();
        services.AddScoped<AiToolRegistry>();
        services.AddScoped<IAiChatService, AiChatService>();

        return services;
    }
}
