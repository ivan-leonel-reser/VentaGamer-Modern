using VentaGamer.Infrastructure.Persistence.Seed;

namespace VentaGamer.UnitTests;

/// <summary>
/// Catalogo real (componentes.json embebido) cargado en memoria, igual que lo usan los
/// validadores de docs/. Se busca por titulo, nunca por id: si el JSON cambia de orden los
/// tests siguen apuntando al mismo producto.
/// </summary>
internal static class Catalog
{
    private static readonly Lazy<IReadOnlyList<ComponentSnapshot>> Items = new(ComponentCatalogSeeder.InMemoryCatalog);

    public static IReadOnlyList<ComponentSnapshot> All => Items.Value;

    public static IEnumerable<ComponentSnapshot> OfType(ComponentType type) => All.Where(p => p.ComponentType == type);

    /// <summary>Equivalente a <c>find(sub)</c> de validar_acumulativo.py: el primero cuyo titulo contiene el texto.</summary>
    public static ComponentSnapshot Find(string titlePart) =>
        All.FirstOrDefault(p => p.Title.Contains(titlePart, StringComparison.OrdinalIgnoreCase))
        ?? throw new InvalidOperationException($"No hay ningun componente cuyo titulo contenga '{titlePart}'");

    /// <summary>Equivalente a <c>candidates(kind, c)</c>: lo que satisface TODAS las restricciones del carrito.</summary>
    public static IReadOnlyList<ComponentSnapshot> Candidates(ComponentType type, params ComponentSnapshot[] cart)
    {
        var profile = CompatibilityProfile.From(cart);
        return OfType(type).Where(profile.Satisfies).ToList();
    }

    public static bool AnyTitleContains(IEnumerable<ComponentSnapshot> items, string part) =>
        items.Any(p => p.Title.Contains(part, StringComparison.OrdinalIgnoreCase));
}
