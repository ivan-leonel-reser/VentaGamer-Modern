using VentaGamer.Application.Compatibility;
using VentaGamer.Domain.Entities;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Infrastructure.Compatibility;

/// <summary>Traduce entidades EF a los snapshots/DTOs que consume el motor y la API.</summary>
public static class SpecMapper
{
    /// <summary>Requiere que <c>spec.Product</c> este cargado (Include).</summary>
    public static ComponentSnapshot ToSnapshot(ProductSpec spec) => ToSnapshot(spec, spec.Product, spec.ProductId);

    /// <summary>Variante sin navegacion cargada: la usa el catalogo en memoria (tests y benchmarks).</summary>
    public static ComponentSnapshot ToSnapshot(ProductSpec spec, Product p, int productId)
    {
        return new ComponentSnapshot
        {
            ProductId = productId,
            Title = p.Title,
            Category = p.Category,
            Price = p.Price,
            Stock = p.Stock,
            IsActive = p.IsActive,
            ImageUrl = p.ImageUrl,
            ComponentType = spec.ComponentType,
            Brand = spec.Brand,
            Model = spec.Model,
            Description = spec.Description,
            Socket = spec.Socket,
            MemoryType = spec.MemoryType,
            MemorySpeedMhz = spec.MemorySpeedMhz,
            MemoryCapacityGb = spec.MemoryCapacityGb,
            MemoryModules = spec.MemoryModules,
            MemorySlots = spec.MemorySlots,
            MaxMemoryGb = spec.MaxMemoryGb,
            FormFactor = spec.FormFactor,
            SupportedFormFactors = spec.SupportedFormFactors,
            Chipset = spec.Chipset,
            TdpWatts = spec.TdpWatts,
            RecommendedPsuWatts = spec.RecommendedPsuWatts,
            PowerWatts = spec.PowerWatts,
            EfficiencyRating = spec.EfficiencyRating,
            HasIntegratedGraphics = spec.HasIntegratedGraphics,
            RequiresCooler = spec.RequiresCooler,
            Cores = spec.Cores,
            Threads = spec.Threads,
            BoostClockGhz = spec.BoostClockGhz,
            VramGb = spec.VramGb,
            LengthMm = spec.LengthMm,
            HeightMm = spec.HeightMm,
            CoolerTdpRating = spec.CoolerTdpRating,
            SupportedSockets = spec.SupportedSockets,
            MaxGpuLengthMm = spec.MaxGpuLengthMm,
            MaxCoolerHeightMm = spec.MaxCoolerHeightMm,
            StorageInterface = spec.StorageInterface,
            StorageCapacityGb = spec.StorageCapacityGb,
            M2Slots = spec.M2Slots,
            SataPorts = spec.SataPorts,
            PcieVersion = spec.PcieVersion,
        };
    }

    public static ProductSpecDto ToDto(ComponentSnapshot s) => new(
        s.ProductId, s.Title, s.ComponentType.ToString(), s.Brand, s.Model, s.Description,
        s.Socket, s.MemoryType, s.MemorySpeedMhz, s.MemoryCapacityGb, s.MemoryModules,
        s.MemorySlots, s.MaxMemoryGb, s.FormFactor, s.SupportedFormFactors, s.Chipset,
        s.TdpWatts, s.RecommendedPsuWatts, s.PowerWatts, s.EfficiencyRating,
        s.HasIntegratedGraphics, s.RequiresCooler, s.Cores, s.Threads, s.BoostClockGhz,
        s.VramGb, s.LengthMm, s.HeightMm, s.CoolerTdpRating, s.SupportedSockets,
        s.MaxGpuLengthMm, s.MaxCoolerHeightMm, s.StorageInterface, s.StorageCapacityGb,
        s.M2Slots, s.SataPorts, s.PcieVersion, Chips(s));

    /// <summary>Specs clave para la card del catalogo (2 a 4 chips por tipo).</summary>
    public static IReadOnlyList<SpecChipDto> Chips(ComponentSnapshot s)
    {
        var chips = new List<SpecChipDto>();
        void Add(string label, string? value)
        {
            if (!string.IsNullOrWhiteSpace(value)) chips.Add(new SpecChipDto(label, value));
        }

        switch (s.ComponentType)
        {
            case ComponentType.Cpu:
                Add("Socket", s.Socket);
                Add("Memoria", s.MemoryType);
                if (s.Cores is > 0) Add("Nucleos", $"{s.Cores}C/{s.Threads}T");
                if (s.TdpWatts is > 0) Add("TDP", $"{s.TdpWatts}W");
                break;

            case ComponentType.Motherboard:
                Add("Socket", s.Socket);
                Add("Memoria", s.MemoryType);
                Add("Formato", s.FormFactor);
                if (s.MemorySlots is > 0) Add("Slots RAM", s.MemorySlots.ToString());
                if (s.M2Slots is > 0) Add("M.2", s.M2Slots.ToString());
                break;

            case ComponentType.Ram:
                Add("Tipo", s.MemoryType);
                if (s.MemorySpeedMhz is > 0) Add("Velocidad", $"{s.MemorySpeedMhz} MHz");
                if (s.MemoryCapacityGb is > 0)
                    Add("Capacidad", s.MemoryModules is > 1
                        ? $"{s.MemoryCapacityGb}GB ({s.MemoryModules}x{s.MemoryCapacityGb / s.MemoryModules})"
                        : $"{s.MemoryCapacityGb}GB");
                break;

            case ComponentType.Gpu:
                if (s.VramGb is > 0) Add("VRAM", $"{s.VramGb}GB");
                if (s.TdpWatts is > 0) Add("TDP", $"{s.TdpWatts}W");
                if (s.LengthMm is > 0) Add("Largo", $"{s.LengthMm}mm");
                if (s.RecommendedPsuWatts is > 0) Add("Fuente sugerida", $"{s.RecommendedPsuWatts}W");
                break;

            case ComponentType.PowerSupply:
                if (s.PowerWatts is > 0) Add("Potencia", $"{s.PowerWatts}W");
                Add("Certificacion", s.EfficiencyRating);
                Add("Formato", s.FormFactor);
                break;

            case ComponentType.Storage:
                Add("Interfaz", s.StorageInterface);
                if (s.StorageCapacityGb is > 0)
                    Add("Capacidad", s.StorageCapacityGb >= 1000
                        ? $"{s.StorageCapacityGb / 1000}TB"
                        : $"{s.StorageCapacityGb}GB");
                break;

            case ComponentType.Case:
                Add("Admite", s.SupportedFormFactors);
                if (s.MaxGpuLengthMm is > 0) Add("GPU hasta", $"{s.MaxGpuLengthMm}mm");
                if (s.MaxCoolerHeightMm is > 0) Add("Cooler hasta", $"{s.MaxCoolerHeightMm}mm");
                break;

            case ComponentType.Cooler:
                Add("Sockets", s.SupportedSockets);
                if (s.HeightMm is > 0) Add("Altura", $"{s.HeightMm}mm");
                if (s.CoolerTdpRating is > 0) Add("Disipa", $"{s.CoolerTdpRating}W");
                break;
        }

        return chips;
    }

    public static CandidateDto ToCandidate(ComponentSnapshot s, string reason, IReadOnlyList<string> warnings) => new(
        s.ProductId, s.Title, s.Category, s.ComponentType.ToString(), s.Brand, s.Model,
        s.Price, s.Stock, s.ImageUrl, reason, warnings, Chips(s));

    public static BuildItemDto ToBuildItem(ComponentSnapshot s, bool owned, string reason) => new(
        s.ComponentType.ToString(), s.ProductId, s.Title, s.Brand, s.Model,
        s.Price, s.Stock, s.ImageUrl, owned, reason);

    /// <summary>Etiqueta en castellano para el tipo de componente.</summary>
    public static string Label(ComponentType type) => type switch
    {
        ComponentType.Cpu => "Procesador",
        ComponentType.Motherboard => "Placa madre",
        ComponentType.Ram => "Memoria RAM",
        ComponentType.Gpu => "Placa de video",
        ComponentType.Storage => "Almacenamiento",
        ComponentType.PowerSupply => "Fuente",
        ComponentType.Case => "Gabinete",
        ComponentType.Cooler => "Refrigeracion",
        ComponentType.Monitor => "Monitor",
        ComponentType.Peripheral => "Periferico",
        _ => type.ToString(),
    };
}
