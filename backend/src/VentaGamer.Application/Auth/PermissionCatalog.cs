namespace VentaGamer.Application.Auth;

/// <summary>
/// Catalogo canonico de permisos: UNA sola fuente para el seeder, las policies de autorizacion
/// (Program.cs) y las reglas anti-escalada del panel admin (antes la lista estaba copiada a mano
/// en tres lugares).
/// <para>
/// <b>Privilegiado</b> = da poder sobre datos de otros o sobre el sistema. Las reglas anti-escalada
/// (A4) solo miran estos: un admin sin <c>cart.use</c> puede igual asignarle el rol "User" a un
/// cliente, pero nadie puede otorgar <c>roles.write</c> u <c>orders.read.all</c> si no los tiene.
/// </para>
/// </summary>
public static class PermissionCatalog
{
    public sealed record Definition(string Code, string Description, bool Privileged);

    public static readonly IReadOnlyList<Definition> All =
    [
        new("products.read", "Ver catalogo de productos", false),
        new("products.write", "Crear / editar / eliminar productos", true),
        new("cart.use", "Usar el carrito y comprar", false),
        new("orders.read.own", "Ver pedidos propios", false),
        new("orders.read.all", "Ver pedidos de todos los usuarios", true),
        new("orders.manage", "Cambiar el estado de los pedidos (pagado, enviado, entregado, cancelado)", true),
        new("users.register", "Listar y registrar usuarios", true),
        new("roles.read", "Ver roles y permisos", true),
        new("roles.write", "Crear / editar / eliminar roles y permisos", true),
        new("audit.read", "Consultar bitacora", true),
        new("backup.manage", "Crear / restaurar backups", true),
        new("integrity.check", "Validar integridad de datos", true),
        new("profile.read", "Ver perfil propio (idioma, ayuda)", false),
        new("chat.use", "Usar el chat IA (GG)", false),
        new("ai.manage", "Configurar el asistente IA (URL y modelo de Ollama)", true),
        new("wishlist.use", "Lista de deseos, builds guardadas y avisos de precio/stock", false),
        new("b2b.access", "Integracion B2B: catalogo y stock por SOAP/gRPC para socios", true),
    ];

    private static readonly Dictionary<string, Definition> ByCode =
        All.ToDictionary(p => p.Code, StringComparer.Ordinal);

    public static IEnumerable<string> Codes => All.Select(p => p.Code);

    public static bool Exists(string code) => ByCode.ContainsKey(code);

    /// <summary>Un codigo desconocido se trata como privilegiado (fail-closed).</summary>
    public static bool IsPrivileged(string code) => !ByCode.TryGetValue(code, out var def) || def.Privileged;
}
