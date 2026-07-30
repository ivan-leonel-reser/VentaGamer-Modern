using VentaGamer.Domain.Enums;

namespace VentaGamer.Application.Compatibility;

/// <summary>
/// Vista plana e inmutable de Product + ProductSpec. El motor de compatibilidad trabaja
/// SOLO sobre snapshots: es lo que permite testear el motor sin base de datos y evita
/// que entidades trackeadas se filtren a la capa de reglas.
/// </summary>
public sealed record ComponentSnapshot
{
    public required int ProductId { get; init; }
    public required string Title { get; init; }
    public required string Category { get; init; }
    public required decimal Price { get; init; }
    public required int Stock { get; init; }
    public bool IsActive { get; init; } = true;
    public string? ImageUrl { get; init; }

    public required ComponentType ComponentType { get; init; }
    public required string Brand { get; init; }
    public required string Model { get; init; }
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

    /// <summary>Nombre corto para mensajes al usuario ("tu 5600", "tu B550 TOMAHAWK").</summary>
    public string ShortName => string.IsNullOrWhiteSpace(Model) ? Title : Model;
}

/// <summary>Helpers de parsing compartidos por todo el motor.</summary>
public static class SpecValues
{
    /// <summary>Parte un CSV ("AM4,AM5,LGA1700") en items limpios. Nunca devuelve null.</summary>
    public static IReadOnlyList<string> Csv(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return Array.Empty<string>();
        return value.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
    }

    public static bool CsvContains(string? csv, string? needle)
    {
        if (string.IsNullOrWhiteSpace(needle)) return true;
        return Csv(csv).Any(x => string.Equals(x, needle, StringComparison.OrdinalIgnoreCase));
    }

    public static int Or0(int? value) => value ?? 0;
}
