using VentaGamer.Domain.Enums;

namespace VentaGamer.Domain.Entities;

/// <summary>
/// Ficha tecnica de un producto que ademas es un componente de PC. Relacion 1:1 opcional
/// con <see cref="Product"/>: un producto sin spec (una remera, un juego) sigue funcionando.
///
/// Se eligio tabla tipada en vez de una columna JSON porque el motor de compatibilidad
/// necesita filtrar con LINQ traducible a SQL (WHERE Socket = 'AM5' AND MemoryType = 'DDR5').
///
/// La PK es <see cref="ProductId"/> (no hereda de EntityBase): la identidad de la spec
/// ES la del producto.
/// </summary>
public class ProductSpec
{
    public int ProductId { get; private set; }
    public Product Product { get; private set; } = null!;

    public ComponentType ComponentType { get; private set; }
    public string Brand { get; private set; } = default!;
    public string Model { get; private set; } = default!;
    public string? Description { get; private set; }

    // --- Plataforma (Cpu, Motherboard, Cooler) ---
    public string? Socket { get; private set; }

    // --- Memoria (Cpu, Motherboard, Ram) ---
    /// <summary>CSV cuando el CPU soporta dos generaciones: "DDR4,DDR5".</summary>
    public string? MemoryType { get; private set; }
    public int? MemorySpeedMhz { get; private set; }
    public int? MemoryCapacityGb { get; private set; }
    public int? MemoryModules { get; private set; }
    public int? MemorySlots { get; private set; }
    public int? MaxMemoryGb { get; private set; }

    // --- Formato (Motherboard, PowerSupply / Case) ---
    public string? FormFactor { get; private set; }
    /// <summary>CSV de form factors que admite el gabinete: "ATX,MicroATX,MiniITX".</summary>
    public string? SupportedFormFactors { get; private set; }

    public string? Chipset { get; private set; }

    // --- Energia ---
    public int? TdpWatts { get; private set; }
    public int? RecommendedPsuWatts { get; private set; }
    public int? PowerWatts { get; private set; }
    public string? EfficiencyRating { get; private set; }

    // --- Cpu ---
    public bool? HasIntegratedGraphics { get; private set; }
    public bool? RequiresCooler { get; private set; }
    public int? Cores { get; private set; }
    public int? Threads { get; private set; }
    public decimal? BoostClockGhz { get; private set; }

    // --- Gpu ---
    public int? VramGb { get; private set; }
    public int? LengthMm { get; private set; }

    // --- Cooler ---
    public int? HeightMm { get; private set; }
    public int? CoolerTdpRating { get; private set; }
    /// <summary>CSV de sockets soportados por el cooler: "AM4,AM5,LGA1700".</summary>
    public string? SupportedSockets { get; private set; }

    // --- Case ---
    public int? MaxGpuLengthMm { get; private set; }
    public int? MaxCoolerHeightMm { get; private set; }

    // --- Almacenamiento ---
    public string? StorageInterface { get; private set; }
    public int? StorageCapacityGb { get; private set; }
    public int? M2Slots { get; private set; }
    public int? SataPorts { get; private set; }

    public string? PcieVersion { get; private set; }

    private ProductSpec() { }

    public ProductSpec(int productId, ComponentType componentType, string brand, string model, string? description = null)
    {
        if (string.IsNullOrWhiteSpace(brand)) throw new ArgumentException("La marca es obligatoria", nameof(brand));
        if (string.IsNullOrWhiteSpace(model)) throw new ArgumentException("El modelo es obligatorio", nameof(model));

        ProductId = productId;
        ComponentType = componentType;
        Brand = brand.Trim();
        Model = model.Trim();
        Description = description;
    }

    /// <summary>Reasigna los campos comunes (idempotencia del seeder).</summary>
    public void SetIdentity(ComponentType componentType, string brand, string model, string? description)
    {
        ComponentType = componentType;
        Brand = brand.Trim();
        Model = model.Trim();
        Description = description;
    }

    /// <summary>Limpia todos los campos tipados antes de reaplicar una ficha (idempotencia).</summary>
    public void ClearTypedFields()
    {
        Socket = null; MemoryType = null; MemorySpeedMhz = null; MemoryCapacityGb = null;
        MemoryModules = null; MemorySlots = null; MaxMemoryGb = null; FormFactor = null;
        SupportedFormFactors = null; Chipset = null; TdpWatts = null; RecommendedPsuWatts = null;
        PowerWatts = null; EfficiencyRating = null; HasIntegratedGraphics = null; RequiresCooler = null;
        Cores = null; Threads = null; BoostClockGhz = null; VramGb = null; LengthMm = null;
        HeightMm = null; CoolerTdpRating = null; SupportedSockets = null; MaxGpuLengthMm = null;
        MaxCoolerHeightMm = null; StorageInterface = null; StorageCapacityGb = null;
        M2Slots = null; SataPorts = null; PcieVersion = null;
    }

    public void SetCpu(string? socket, string? memoryType, int? memorySpeedMhz, int? tdpWatts,
        int? cores, int? threads, decimal? boostClockGhz, bool? hasIntegratedGraphics, bool? requiresCooler)
    {
        Socket = socket; MemoryType = memoryType; MemorySpeedMhz = memorySpeedMhz; TdpWatts = tdpWatts;
        Cores = cores; Threads = threads; BoostClockGhz = boostClockGhz;
        HasIntegratedGraphics = hasIntegratedGraphics; RequiresCooler = requiresCooler;
    }

    public void SetMotherboard(string? socket, string? memoryType, int? memorySpeedMhz, int? memorySlots,
        int? maxMemoryGb, string? formFactor, string? chipset, int? m2Slots, int? sataPorts,
        string? pcieVersion, string? storageInterface)
    {
        Socket = socket; MemoryType = memoryType; MemorySpeedMhz = memorySpeedMhz; MemorySlots = memorySlots;
        MaxMemoryGb = maxMemoryGb; FormFactor = formFactor; Chipset = chipset; M2Slots = m2Slots;
        SataPorts = sataPorts; PcieVersion = pcieVersion; StorageInterface = storageInterface;
    }

    public void SetRam(string? memoryType, int? memorySpeedMhz, int? memoryCapacityGb, int? memoryModules)
    {
        MemoryType = memoryType; MemorySpeedMhz = memorySpeedMhz;
        MemoryCapacityGb = memoryCapacityGb; MemoryModules = memoryModules;
    }

    public void SetGpu(int? vramGb, int? tdpWatts, int? recommendedPsuWatts, int? lengthMm,
        string? pcieVersion, string? chipset, decimal? boostClockGhz)
    {
        VramGb = vramGb; TdpWatts = tdpWatts; RecommendedPsuWatts = recommendedPsuWatts;
        LengthMm = lengthMm; PcieVersion = pcieVersion; Chipset = chipset; BoostClockGhz = boostClockGhz;
    }

    public void SetPowerSupply(int? powerWatts, string? efficiencyRating, string? formFactor)
    {
        PowerWatts = powerWatts; EfficiencyRating = efficiencyRating; FormFactor = formFactor;
    }

    public void SetCase(string? supportedFormFactors, int? maxGpuLengthMm, int? maxCoolerHeightMm)
    {
        SupportedFormFactors = supportedFormFactors;
        MaxGpuLengthMm = maxGpuLengthMm; MaxCoolerHeightMm = maxCoolerHeightMm;
    }

    public void SetCooler(string? supportedSockets, int? heightMm, int? coolerTdpRating)
    {
        SupportedSockets = supportedSockets; HeightMm = heightMm; CoolerTdpRating = coolerTdpRating;
    }

    public void SetStorage(string? storageInterface, int? storageCapacityGb, string? pcieVersion)
    {
        StorageInterface = storageInterface; StorageCapacityGb = storageCapacityGb; PcieVersion = pcieVersion;
    }
}
