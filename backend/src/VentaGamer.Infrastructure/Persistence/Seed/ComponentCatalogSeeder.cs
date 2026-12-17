using VentaGamer.Infrastructure.Compatibility;
using VentaGamer.Application.Compatibility;
using System.Reflection;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using VentaGamer.Domain.Entities;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Infrastructure.Persistence.Seed;

/// <summary>
/// Carga el catalogo de componentes de PC (85 productos con specs reales) desde el JSON
/// embebido en el assembly.
///
/// Idempotente: matchea por Title. Si el producto ya existe no lo duplica ni le pisa el
/// precio/stock (un admin pudo haberlos cambiado); solo reescribe la ficha tecnica.
/// Los 20 productos genericos que seedea <see cref="DbSeeder"/> conviven sin problema:
/// quedan sin Spec, que es opcional.
/// </summary>
public static class ComponentCatalogSeeder
{
    private const string ResourceName = "VentaGamer.Infrastructure.Persistence.Seed.Data.componentes.json";

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
    };

    public static async Task SeedAsync(AppDbContext db, ILogger logger, CancellationToken ct = default)
    {
        var items = ReadCatalog(logger);
        if (items.Count == 0) return;

        // 1) Productos faltantes
        var titles = items.Select(i => i.Title).ToList();
        var existing = await db.Products
            .Where(p => titles.Contains(p.Title))
            .ToDictionaryAsync(p => p.Title, ct);

        var created = 0;
        foreach (var item in items)
        {
            if (existing.ContainsKey(item.Title)) continue;
            var product = new Product(item.Title, item.Category, item.Price, item.Stock);
            db.Products.Add(product);
            existing[item.Title] = product;
            created++;
        }

        if (created > 0) await db.SaveChangesAsync(ct);

        // 2) Fichas tecnicas (upsert)
        var productIds = existing.Values.Select(p => p.Id).ToList();
        var specs = await db.ProductSpecs
            .Where(s => productIds.Contains(s.ProductId))
            .ToDictionaryAsync(s => s.ProductId, ct);

        var addedSpecs = 0;
        var updatedSpecs = 0;

        foreach (var item in items)
        {
            if (!existing.TryGetValue(item.Title, out var product)) continue;

            if (!Enum.TryParse<ComponentType>(item.ComponentType, ignoreCase: true, out var type))
            {
                logger.LogWarning("componentes.json: tipo desconocido '{Type}' en '{Title}'", item.ComponentType, item.Title);
                continue;
            }

            if (!specs.TryGetValue(product.Id, out var spec))
            {
                spec = new ProductSpec(product.Id, type, item.Brand, item.Model, item.Description);
                db.ProductSpecs.Add(spec);
                specs[product.Id] = spec;
                addedSpecs++;
            }
            else
            {
                spec.SetIdentity(type, item.Brand, item.Model, item.Description);
                updatedSpecs++;
            }

            // Se limpia antes de reaplicar: si un producto cambia de tipo no quedan
            // campos huerfanos del tipo anterior.
            spec.ClearTypedFields();
            Apply(spec, type, item);
        }

        if (addedSpecs > 0 || updatedSpecs > 0) await db.SaveChangesAsync(ct);

        logger.LogInformation(
            "Catalogo de componentes: {Created} productos nuevos, {Added} specs nuevas, {Updated} specs actualizadas",
            created, addedSpecs, updatedSpecs);
    }

    private static void Apply(ProductSpec spec, ComponentType type, ComponentJson i)
    {
        switch (type)
        {
            case ComponentType.Cpu:
                spec.SetCpu(i.Socket, i.MemoryType, i.MemorySpeedMhz, i.TdpWatts, i.Cores, i.Threads,
                    i.BoostClockGhz, i.HasIntegratedGraphics, i.RequiresCooler);
                break;

            case ComponentType.Motherboard:
                spec.SetMotherboard(i.Socket, i.MemoryType, i.MemorySpeedMhz, i.MemorySlots, i.MaxMemoryGb,
                    i.FormFactor, i.Chipset, i.M2Slots, i.SataPorts, i.PcieVersion, i.StorageInterface);
                break;

            case ComponentType.Ram:
                spec.SetRam(i.MemoryType, i.MemorySpeedMhz, i.MemoryCapacityGb, i.MemoryModules);
                break;

            case ComponentType.Gpu:
                spec.SetGpu(i.VramGb, i.TdpWatts, i.RecommendedPsuWatts, i.LengthMm, i.PcieVersion,
                    i.Chipset, i.BoostClockGhz);
                break;

            case ComponentType.PowerSupply:
                spec.SetPowerSupply(i.PowerWatts, i.EfficiencyRating, i.FormFactor);
                break;

            case ComponentType.Storage:
                spec.SetStorage(i.StorageInterface, i.StorageCapacityGb, i.PcieVersion);
                break;

            case ComponentType.Case:
                spec.SetCase(i.SupportedFormFactors, i.MaxGpuLengthMm, i.MaxCoolerHeightMm);
                break;

            case ComponentType.Cooler:
                spec.SetCooler(i.SupportedSockets, i.HeightMm, i.CoolerTdpRating);
                break;

            // Monitor y Peripheral no tienen campos tipados: solo marca, modelo y descripcion.
        }
    }

    /// <summary>
    /// El catalogo del seed como snapshots, sin BD (ids 1..N en el orden del JSON). Pasa por las
    /// mismas entidades y setters que el seeder, asi la normalizacion es identica a la de la BD.
    /// Lo usan los tests del motor y los benchmarks.
    /// </summary>
    public static IReadOnlyList<ComponentSnapshot> InMemoryCatalog()
    {
        var items = ReadCatalog(Microsoft.Extensions.Logging.Abstractions.NullLogger.Instance);
        var result = new List<ComponentSnapshot>(items.Count);
        for (var i = 0; i < items.Count; i++)
        {
            var item = items[i];
            if (!Enum.TryParse<ComponentType>(item.ComponentType, ignoreCase: true, out var type)) continue;
            var product = new Product(item.Title, item.Category, item.Price, item.Stock);
            var spec = new ProductSpec(i + 1, type, item.Brand, item.Model, item.Description);
            Apply(spec, type, item);
            result.Add(SpecMapper.ToSnapshot(spec, product, i + 1));
        }
        return result;
    }

    public static IReadOnlyList<ComponentJson> ReadCatalog(ILogger logger)
    {
        using var stream = typeof(ComponentCatalogSeeder).GetTypeInfo().Assembly
            .GetManifestResourceStream(ResourceName);

        if (stream is null)
        {
            logger.LogWarning("No se encontro el recurso embebido {Resource}: no se seedean componentes", ResourceName);
            return Array.Empty<ComponentJson>();
        }

        var items = JsonSerializer.Deserialize<List<ComponentJson>>(stream, JsonOptions);
        return items ?? new List<ComponentJson>();
    }

    /// <summary>Fila del JSON. Los nullables reflejan que cada tipo usa un subconjunto de campos.</summary>
    public sealed record ComponentJson
    {
        public string Title { get; init; } = "";
        public string Category { get; init; } = "";
        public decimal Price { get; init; }
        public int Stock { get; init; }
        public string ComponentType { get; init; } = "";
        public string Brand { get; init; } = "";
        public string Model { get; init; } = "";
        public string? Description { get; init; }

        public string? Socket { get; init; }
        public string? MemoryType { get; init; }
        public int? MemorySpeedMhz { get; init; }
        public int? MemoryCapacityGb { get; init; }
        public int? MemoryModules { get; init; }
        public int? MemorySlots { get; init; }
        public int? MaxMemoryGb { get; init; }
        public string? FormFactor { get; init; }
        public string? SupportedFormFactors { get; init; }
        public string? Chipset { get; init; }
        public int? TdpWatts { get; init; }
        public int? RecommendedPsuWatts { get; init; }
        public int? PowerWatts { get; init; }
        public string? EfficiencyRating { get; init; }
        public bool? HasIntegratedGraphics { get; init; }
        public bool? RequiresCooler { get; init; }
        public int? Cores { get; init; }
        public int? Threads { get; init; }
        public decimal? BoostClockGhz { get; init; }
        public int? VramGb { get; init; }
        public int? LengthMm { get; init; }
        public int? HeightMm { get; init; }
        public int? CoolerTdpRating { get; init; }
        public string? SupportedSockets { get; init; }
        public int? MaxGpuLengthMm { get; init; }
        public int? MaxCoolerHeightMm { get; init; }
        public string? StorageInterface { get; init; }
        public int? StorageCapacityGb { get; init; }
        public int? M2Slots { get; init; }
        public int? SataPorts { get; init; }
        public string? PcieVersion { get; init; }
    }
}
