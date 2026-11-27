using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using VentaGamer.Application.Auth;
using VentaGamer.Domain.Entities;

namespace VentaGamer.Infrastructure.Persistence.Seed;

public static class DbSeeder
{
    /// <summary>Permisos canonicos (fuente unica en <see cref="PermissionCatalog"/>).</summary>
    public static IEnumerable<(string Code, string Description)> PermissionsCatalog =>
        PermissionCatalog.All.Select(p => (p.Code, p.Description));

    /// <summary>
    /// Estado DESEADO de los roles del sistema en la ultima version del RBAC. Solo se usa entero
    /// en una BD nueva; en una BD existente se aplican las <see cref="RbacMigrations"/> pendientes.
    /// </summary>
    public static readonly (string Name, string Description, string[] Permissions)[] RolesCatalog =
    {
        ("Admin", "Administrador del sistema", new[]
        {
            "products.read", "products.write",
            "orders.read.all", "orders.manage",
            "users.register",
            "roles.read", "roles.write",
            "audit.read",
            "backup.manage", "integrity.check",
            "profile.read", "chat.use", "ai.manage", "b2b.access",
        }),
        ("WebMaster", "Mantenimiento tecnico", new[]
        {
            "products.read",
            "orders.read.all",       // para diagnostico
            "users.register",        // para correlacionar bitacora con usuarios
            "audit.read",
            "backup.manage",
            "integrity.check",
            "profile.read", "chat.use", "ai.manage",
        }),
        ("User", "Cliente final", new[]
        {
            "products.read",
            "cart.use",
            "orders.read.own",
            "profile.read", "chat.use", "wishlist.use",
        }),
        ("Tester", "QA / pruebas (read-only total)", new[]
        {
            "products.read",
            "cart.use",
            "orders.read.own", "orders.read.all",
            // "users.register" removido (A-1): habilitaba listar usuarios y era el permiso
            // con el que un rol read-only podia auto-promoverse a Admin.
            "roles.read",
            "audit.read",
            "integrity.check",
            "profile.read", "chat.use", "wishlist.use",
        }),
        ("Partner", "Socio B2B (consume catalogo y stock por SOAP/gRPC)", new[]
        {
            "products.read", "b2b.access",
        }),
    };

    /// <summary>Clave de SystemSettings con la version del RBAC aplicada a la BD.</summary>
    public const string RbacVersionKey = "Seed:RbacVersion";

    /// <summary>
    /// Etapa 13 (A5): cambios de permisos de los roles base como MIGRACIONES numeradas que se
    /// aplican UNA vez. Antes el seeder "reconciliaba" los roles base contra el catalogo en cada
    /// arranque: si un admin le sacaba un permiso a "User" desde el panel, al reiniciar la API el
    /// permiso volvia solo (y viceversa). Ahora lo que el admin cambia, queda.
    /// La version 1 es el estado de la etapa 12 (BD creadas antes de esta etapa).
    /// </summary>
    internal sealed record RbacMigration(int Version, string Description,
        (string Role, string[] Grant)[] Grants, string[] NewRoles);

    internal static readonly RbacMigration[] RbacMigrations =
    {
        new(2, "Etapa 13: estados de pedido, config IA, lista de deseos, B2B y rol Partner",
            Grants:
            [
                ("Admin", ["orders.manage", "ai.manage", "b2b.access"]),
                ("WebMaster", ["ai.manage"]),
                ("User", ["wishlist.use"]),
                ("Tester", ["wishlist.use"]),
            ],
            NewRoles: ["Partner"]),
    };

    public static int LatestRbacVersion => RbacMigrations.Max(m => m.Version);

    public static readonly (string Code, string Name)[] LanguagesCatalog =
    {
        ("es", "Espanol"),
        ("en", "English"),
        ("pt", "Portugues"),
    };

    /// <summary>
    /// Password del admin bootstrap SOLO para desarrollo. En produccion hay que pasar
    /// <c>Seed:AdminPassword</c> (env var <c>Seed__AdminPassword</c>) y cambiarla al primer login.
    /// </summary>
    public const string DefaultAdminPassword = "Admin123!";

    // Usuarios demo: se crean unicamente en Development (ver parametro seedDemoUsers).
    private static readonly (string Username, string Password, string RoleName)[] DemoUsers =
    {
        ("cliente",    "Cliente123!",    "User"),
        ("juan",       "Juan123!",       "User"),
        ("webmaster",  "WebMaster123!",  "WebMaster"),
        ("tester",     "Tester123!",     "Tester"),
        // Socio B2B de prueba (unidad 3): consume /soap/b2b. El rol Partner lo crea la
        // migracion RBAC v2, que corre antes que este bloque; si faltara, el usuario se saltea.
        ("partner",    "Partner123!",    "Partner"),
    };

    /// <param name="seedDemoUsers">Solo <c>true</c> en Development: crea cliente/juan/webmaster/tester/partner.</param>
    /// <param name="adminPassword">Password del admin bootstrap. Si viene null se usa la de desarrollo.</param>
    public static async Task SeedAsync(
        AppDbContext db,
        ILogger logger,
        IPasswordHasher<AppUser> hasher,
        bool seedDemoUsers = false,
        string? adminPassword = null,
        CancellationToken ct = default)
    {
        var usingDefaultAdminPassword = string.IsNullOrWhiteSpace(adminPassword);
        var effectiveAdminPassword = usingDefaultAdminPassword ? DefaultAdminPassword : adminPassword!;

        await db.Database.MigrateAsync(ct);

        var changed = false;

        if (!await db.Languages.AnyAsync(ct))
        {
            foreach (var (code, name) in LanguagesCatalog)
                db.Languages.Add(new Language(code, name));
            changed = true;
            logger.LogInformation("Seeded {Count} languages", LanguagesCatalog.Length);
        }

        // Reconciliar catalogo de permisos:
        // 1) Migracion historica: si existe 'config.read' y NO existe 'profile.read', se renombra.
        // 2) Agregar permisos faltantes del catalogo (idempotente).
        var existing = await db.Permissions.AsNoTracking().ToDictionaryAsync(p => p.Code, ct);

        if (existing.TryGetValue("config.read", out var legacyConfigRead) && !existing.ContainsKey("profile.read"))
        {
            await db.Database.ExecuteSqlRawAsync(
                "UPDATE Permissions SET Code = {0}, Description = {1} WHERE Id = {2}",
                "profile.read", "Ver perfil propio (idioma, ayuda)", legacyConfigRead.Id);
            logger.LogInformation("Migrated permission 'config.read' -> 'profile.read' (id={Id})", legacyConfigRead.Id);
            // Limpiar tracker para que la siguiente lectura no devuelva el cache viejo.
            db.ChangeTracker.Clear();
            existing = await db.Permissions.AsNoTracking().ToDictionaryAsync(p => p.Code, ct);
        }

        var addedPerm = false;
        foreach (var (code, desc) in PermissionsCatalog)
        {
            if (existing.ContainsKey(code)) continue;
            db.Permissions.Add(new Permission(code, desc));
            addedPerm = true;
            logger.LogInformation("Adding new permission: {Code}", code);
        }
        if (addedPerm)
        {
            await db.SaveChangesAsync(ct);
            changed = true;
        }

        if (changed)
        {
            await db.SaveChangesAsync(ct);
            changed = false;
        }

        if (!await db.Roles.AnyAsync(ct))
        {
            // BD nueva: se crea el estado deseado completo y se marca la ultima version del RBAC.
            var permissionsByCode = await db.Permissions.ToDictionaryAsync(p => p.Code, ct);
            foreach (var (name, desc, perms) in RolesCatalog)
                await CreateRoleAsync(db, name, desc, perms, permissionsByCode, ct);

            await SetRbacVersionAsync(db, LatestRbacVersion, ct);
            await db.SaveChangesAsync(ct);
            logger.LogInformation("Seeded {Count} roles (RBAC v{Version})", RolesCatalog.Length, LatestRbacVersion);
        }
        else
        {
            await ApplyPendingRbacMigrationsAsync(db, logger, ct);
        }

        var spanish = await db.Languages.FirstAsync(l => l.Code == "es", ct);
        var rolesByName = await db.Roles.ToDictionaryAsync(r => r.Name, ct);

        // Admin (con tratamiento del placeholder hash de etapa 1)
        var adminUser = await db.Users.FirstOrDefaultAsync(u => u.Username == "admin", ct);
        if (adminUser is null)
        {
            var admin = new AppUser("admin", "", rolesByName["Admin"].Id, spanish.Id);
            admin.ChangePassword(hasher.HashPassword(admin, effectiveAdminPassword));
            db.Users.Add(admin);
            await db.SaveChangesAsync(ct);
            // Nunca se loguea material de credencial (M-6).
            logger.LogWarning("Seeded admin user (password tomada de {Source})",
                usingDefaultAdminPassword ? "el default de desarrollo — CAMBIALA" : "Seed:AdminPassword");
        }
        else if (adminUser.PasswordHash == "PENDING_IDENTITY_MIGRATION")
        {
            adminUser.ChangePassword(hasher.HashPassword(adminUser, effectiveAdminPassword));
            await db.SaveChangesAsync(ct);
            logger.LogWarning("Rehashed admin password from placeholder to PBKDF2");
        }

        // Usuarios demo: idempotente y SOLO en Development (M-6).
        if (seedDemoUsers)
        {
            foreach (var (username, password, roleName) in DemoUsers)
            {
                if (await db.Users.AnyAsync(u => u.Username == username, ct)) continue;
                if (!rolesByName.TryGetValue(roleName, out var role))
                {
                    logger.LogWarning("Demo user '{User}' skipped: role '{Role}' not found", username, roleName);
                    continue;
                }

                var user = new AppUser(username, "", role.Id, spanish.Id);
                user.ChangePassword(hasher.HashPassword(user, password));
                db.Users.Add(user);
                logger.LogInformation("Seeded demo user '{User}' (role {Role})", username, roleName);
            }
            await db.SaveChangesAsync(ct);
        }

        if (!await db.Translations.AnyAsync(ct))
        {
            var byCode = await db.Languages.ToDictionaryAsync(l => l.Code, ct);
            var entries = new (string Key, string Es, string En, string Pt)[]
            {
                ("nav.catalog",    "Catalogo",        "Catalog",       "Catalogo"),
                ("nav.cart",       "Carrito",         "Cart",          "Carrinho"),
                ("nav.myOrders",   "Mis compras",     "My orders",     "Minhas compras"),
                ("nav.admin",      "Administracion",  "Admin",         "Administracao"),
                ("nav.audit",      "Bitacora",        "Audit log",     "Auditoria"),
                ("nav.login",      "Iniciar sesion",  "Sign in",       "Entrar"),
                ("nav.logout",     "Salir",           "Sign out",      "Sair"),
                ("catalog.search", "Buscar",          "Search",        "Buscar"),
                ("catalog.empty",  "No hay productos", "No products",   "Sem produtos"),
                ("cart.confirm",   "Confirmar compra", "Confirm",       "Confirmar"),
                ("cart.empty",     "Tu carrito esta vacio", "Your cart is empty", "Carrinho vazio"),
                ("cart.total",     "Total",           "Total",         "Total"),
                ("cart.addToCart", "Agregar al carrito", "Add to cart", "Adicionar"),
                ("orders.placed",  "Compra confirmada", "Order placed", "Compra confirmada"),
                ("orders.downloadPdf", "Descargar comprobante PDF", "Download PDF", "Baixar PDF"),
            };

            foreach (var (key, es, en, pt) in entries)
            {
                if (byCode.TryGetValue("es", out var l1)) db.Translations.Add(new Translation(l1.Id, key, es));
                if (byCode.TryGetValue("en", out var l2)) db.Translations.Add(new Translation(l2.Id, key, en));
                if (byCode.TryGetValue("pt", out var l3)) db.Translations.Add(new Translation(l3.Id, key, pt));
            }
            await db.SaveChangesAsync(ct);
            logger.LogInformation("Seeded {Count} translation entries x 3 languages", entries.Length);
        }

        if (!await db.Products.AnyAsync(ct))
        {
            var demoProducts = new[]
            {
                new Product("PlayStation 5 Slim", "Consolas", 899.99m, 12, "https://images.unsplash.com/photo-1606813907291-d86efa9b94db?w=600"),
                new Product("Xbox Series X", "Consolas", 849.99m, 8, "https://images.unsplash.com/photo-1621259182978-fbf93132d53d?w=600"),
                new Product("Nintendo Switch OLED", "Consolas", 549.99m, 20, "https://images.unsplash.com/photo-1578303512597-81e6cc155b3e?w=600"),
                new Product("DualSense PS5", "Mandos", 79.99m, 50, "https://images.unsplash.com/photo-1606318546408-b2eb59f3a30b?w=600"),
                new Product("Xbox Wireless Controller", "Mandos", 64.99m, 45, "https://images.unsplash.com/photo-1592890288564-76628a30a657?w=600"),
                new Product("Logitech G Pro X", "Auriculares", 129.99m, 30, "https://images.unsplash.com/photo-1583394838336-acd977736f90?w=600"),
                new Product("HyperX Cloud II", "Auriculares", 99.99m, 40, "https://images.unsplash.com/photo-1599669454699-248893623440?w=600"),
                new Product("Razer Viper V2 Pro", "Mouse", 149.99m, 25, "https://images.unsplash.com/photo-1527814050087-3793815479db?w=600"),
                new Product("Logitech G502 Hero", "Mouse", 49.99m, 60, "https://images.unsplash.com/photo-1615663245857-ac93bb7c39e7?w=600"),
                new Product("Corsair K70 RGB", "Teclados", 169.99m, 18, "https://images.unsplash.com/photo-1587829741301-dc798b83add3?w=600"),
                new Product("Keychron K2", "Teclados", 89.99m, 22, "https://images.unsplash.com/photo-1618384887929-16ec33fab9ef?w=600"),
                new Product("LG UltraGear 27GP850", "Monitores", 449.99m, 7, "https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?w=600"),
                new Product("Samsung Odyssey G7", "Monitores", 699.99m, 5, "https://images.unsplash.com/photo-1547119957-637f8679db1e?w=600"),
                new Product("Secretlab Titan Evo", "Sillas", 549.99m, 10, "https://images.unsplash.com/photo-1592078615290-033ee584e267?w=600"),
                new Product("DXRacer King K99", "Sillas", 399.99m, 15, "https://images.unsplash.com/photo-1610555356070-d0efb6505f81?w=600"),
                new Product("Elgato Stream Deck MK.2", "Streaming", 159.99m, 14, "https://images.unsplash.com/photo-1593305841991-05c297ba4575?w=600"),
                new Product("Blue Yeti X", "Streaming", 169.99m, 16, "https://images.unsplash.com/photo-1590602847861-f357a9332bbc?w=600"),
                new Product("EA Sports FC 25", "Juegos", 69.99m, 100, "https://images.unsplash.com/photo-1493711662062-fa541adb3fc8?w=600"),
                new Product("Hogwarts Legacy", "Juegos", 49.99m, 35, "https://images.unsplash.com/photo-1580234811497-9df7fd2f357e?w=600"),
                new Product("Cyberpunk 2077", "Juegos", 39.99m, 28, "https://images.unsplash.com/photo-1604361948742-6cb3a07c3d4d?w=600"),
            };

            db.Products.AddRange(demoProducts);
            await db.SaveChangesAsync(ct);
            logger.LogInformation("Seeded {Count} demo products", demoProducts.Length);
        }

        // Catalogo de componentes de PC (Product + ProductSpec). Va DESPUES del seed generico:
        // es idempotente por Title y convive con los 20 productos demo, que quedan sin Spec.
        await ComponentCatalogSeeder.SeedAsync(db, logger, ct);
    }

    private static async Task<Role> CreateRoleAsync(AppDbContext db, string name, string description,
        IEnumerable<string> permissionCodes, IReadOnlyDictionary<string, Permission> permissionsByCode, CancellationToken ct)
    {
        var role = new Role(name, description);
        db.Roles.Add(role);
        await db.SaveChangesAsync(ct);
        foreach (var code in permissionCodes)
            if (permissionsByCode.TryGetValue(code, out var perm))
                db.RolePermissions.Add(new RolePermission(role.Id, perm.Id));
        return role;
    }

    private static async Task ApplyPendingRbacMigrationsAsync(AppDbContext db, ILogger logger, CancellationToken ct)
    {
        var stored = await db.SystemSettings.AsNoTracking()
            .Where(s => s.Key == RbacVersionKey)
            .Select(s => s.Value)
            .FirstOrDefaultAsync(ct);
        var current = int.TryParse(stored, out var v) ? v : 1;

        var pending = RbacMigrations.Where(m => m.Version > current).OrderBy(m => m.Version).ToList();
        if (pending.Count == 0) return;

        var permissionsByCode = await db.Permissions.ToDictionaryAsync(p => p.Code, ct);
        foreach (var migration in pending)
        {
            var rolesByName = await db.Roles.ToDictionaryAsync(r => r.Name, ct);

            foreach (var roleName in migration.NewRoles)
            {
                if (rolesByName.ContainsKey(roleName)) continue;
                var def = RolesCatalog.First(r => r.Name == roleName);
                rolesByName[roleName] = await CreateRoleAsync(db, def.Name, def.Description, def.Permissions, permissionsByCode, ct);
            }

            foreach (var (roleName, grant) in migration.Grants)
            {
                // Si el admin renombro o borro el rol, la migracion no lo recrea: respeta su decision.
                if (!rolesByName.TryGetValue(roleName, out var role)) continue;
                var has = await db.RolePermissions.Where(rp => rp.RoleId == role.Id).Select(rp => rp.PermissionId).ToListAsync(ct);
                foreach (var code in grant)
                    if (permissionsByCode.TryGetValue(code, out var perm) && !has.Contains(perm.Id))
                        db.RolePermissions.Add(new RolePermission(role.Id, perm.Id));
            }

            await SetRbacVersionAsync(db, migration.Version, ct);
            await db.SaveChangesAsync(ct);
            logger.LogInformation("RBAC migrado a v{Version}: {Description}", migration.Version, migration.Description);
        }
    }

    private static async Task SetRbacVersionAsync(AppDbContext db, int version, CancellationToken ct)
    {
        var value = version.ToString(System.Globalization.CultureInfo.InvariantCulture);
        var setting = await db.SystemSettings.FirstOrDefaultAsync(s => s.Key == RbacVersionKey, ct);
        if (setting is null)
            db.SystemSettings.Add(new SystemSetting(RbacVersionKey, value, "Version del RBAC aplicada por el seeder (no editar)"));
        else
            setting.UpdateValue(value);
    }
}
