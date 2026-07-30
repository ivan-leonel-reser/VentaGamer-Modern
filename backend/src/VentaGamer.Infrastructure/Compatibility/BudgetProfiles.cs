using VentaGamer.Domain.Enums;

namespace VentaGamer.Infrastructure.Compatibility;

/// <summary>
/// Reparto del presupuesto por caso de uso y cual es el componente "ancla"
/// (el que se elige primero porque define el resto del armado).
/// </summary>
public sealed record BudgetProfile(
    string UseCase,
    string Label,
    ComponentType Anchor,
    IReadOnlyDictionary<ComponentType, decimal> Allocation);

public static class BudgetProfiles
{
    private static IReadOnlyDictionary<ComponentType, decimal> Alloc(
        decimal gpu, decimal cpu, decimal mobo, decimal ram,
        decimal storage, decimal psu, decimal box, decimal cooler) =>
        new Dictionary<ComponentType, decimal>
        {
            [ComponentType.Gpu] = gpu,
            [ComponentType.Cpu] = cpu,
            [ComponentType.Motherboard] = mobo,
            [ComponentType.Ram] = ram,
            [ComponentType.Storage] = storage,
            [ComponentType.PowerSupply] = psu,
            [ComponentType.Case] = box,
            [ComponentType.Cooler] = cooler,
        };

    private static readonly Dictionary<string, BudgetProfile> Profiles = new(StringComparer.OrdinalIgnoreCase)
    {
        // El unico reparto que fija la especificacion; el resto sigue el mismo criterio
        // (mas peso a la GPU cuanto mas alta la resolucion, mas al CPU en productividad).
        ["gaming1080"] = new("gaming1080", "Gaming 1080p", ComponentType.Gpu,
            Alloc(gpu: 0.32m, cpu: 0.20m, mobo: 0.12m, ram: 0.09m, storage: 0.09m, psu: 0.08m, box: 0.06m, cooler: 0.04m)),

        ["gaming1440"] = new("gaming1440", "Gaming 1440p", ComponentType.Gpu,
            Alloc(gpu: 0.38m, cpu: 0.18m, mobo: 0.11m, ram: 0.08m, storage: 0.08m, psu: 0.07m, box: 0.06m, cooler: 0.04m)),

        ["gaming4k"] = new("gaming4k", "Gaming 4K", ComponentType.Gpu,
            Alloc(gpu: 0.45m, cpu: 0.16m, mobo: 0.10m, ram: 0.07m, storage: 0.07m, psu: 0.07m, box: 0.05m, cooler: 0.03m)),

        ["oficina"] = new("oficina", "Oficina / uso general", ComponentType.Cpu,
            Alloc(gpu: 0.00m, cpu: 0.28m, mobo: 0.18m, ram: 0.14m, storage: 0.14m, psu: 0.12m, box: 0.10m, cooler: 0.04m)),

        ["streaming"] = new("streaming", "Streaming", ComponentType.Gpu,
            Alloc(gpu: 0.28m, cpu: 0.26m, mobo: 0.12m, ram: 0.10m, storage: 0.09m, psu: 0.07m, box: 0.05m, cooler: 0.03m)),

        ["edicion"] = new("edicion", "Edicion de video / 3D", ComponentType.Cpu,
            Alloc(gpu: 0.24m, cpu: 0.30m, mobo: 0.12m, ram: 0.13m, storage: 0.09m, psu: 0.06m, box: 0.04m, cooler: 0.02m)),
    };

    public static IReadOnlyList<string> UseCases => Profiles.Keys.ToList();

    /// <summary>Devuelve el perfil pedido; si el nombre no existe cae en gaming1080.</summary>
    public static BudgetProfile Resolve(string? useCase)
    {
        if (!string.IsNullOrWhiteSpace(useCase) && Profiles.TryGetValue(useCase.Trim(), out var p)) return p;
        return Profiles["gaming1080"];
    }

    public static bool IsKnown(string? useCase) =>
        !string.IsNullOrWhiteSpace(useCase) && Profiles.ContainsKey(useCase.Trim());

    /// <summary>Porcentaje que suele ocupar un tipo en una build de gaming: base de la afinidad de precio.</summary>
    public static decimal TypicalShare(ComponentType type) =>
        Profiles["gaming1080"].Allocation.TryGetValue(type, out var s) && s > 0 ? s : 0.10m;
}
