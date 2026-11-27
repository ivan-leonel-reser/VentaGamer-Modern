using VentaGamer.Application.Compatibility;
using VentaGamer.Infrastructure.Persistence.Seed;

namespace VentaGamer.Benchmarks;

/// <summary>
/// Catalogos para medir: el real del seed (85 componentes) y uno "escalado" que clona cada
/// componente con precios levemente distintos para agrandar el arbol de busqueda (con el real la
/// busqueda dura milisegundos y el overhead de repartir trabajo tapa la ganancia).
/// </summary>
public static class Catalogs
{
    public static IReadOnlyList<ComponentSnapshot> Real { get; } = ComponentCatalogSeeder.InMemoryCatalog();

    public static IReadOnlyList<ComponentSnapshot> Scaled(int copies)
    {
        var result = new List<ComponentSnapshot>(Real.Count * copies);
        var nextId = 1;
        foreach (var c in Real)
        {
            for (var j = 0; j < copies; j++)
            {
                var factor = 1m + 0.035m * (j - copies / 2);
                result.Add(c with
                {
                    ProductId = nextId++,
                    Title = j == 0 ? c.Title : $"{c.Title} v{j}",
                    Price = Math.Round(c.Price * factor, 2),
                });
            }
        }
        return result;
    }
}
