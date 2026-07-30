using VentaGamer.Application.Compatibility;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Infrastructure.Compatibility;

/// <summary>Una regla que se disparo sobre una build concreta.</summary>
public sealed record RuleFinding(
    CompatibilityRuleCode Code,
    CompatibilitySeverity Severity,
    string Message,
    IReadOnlyList<int> ProductIds)
{
    public RuleFindingDto ToDto() => new(
        Code.ToString(),
        CompatibilityRuleCatalog.TitleOf(Code),
        Severity.ToString(),
        Message,
        ProductIds);
}

/// <summary>
/// Las 16 reglas de la especificacion, evaluadas sobre una build completa.
/// Cada hallazgo es identificable por codigo (R1..R16) para poder mostrarlo y testearlo.
/// </summary>
public static class CompatibilityRules
{
    /// <summary>
    /// Tipos que una build necesita para arrancar. GPU solo si el CPU no tiene graficos
    /// integrados; cooler solo si el CPU lo requiere. Sin CPU en el carrito asumimos el
    /// caso mas comun: hace falta GPU, el cooler todavia no se sabe.
    /// </summary>
    public static IReadOnlyList<ComponentType> RequiredTypes(IReadOnlyList<ComponentSnapshot> build)
    {
        var cpu = build.FirstOrDefault(x => x.ComponentType == ComponentType.Cpu);

        var required = new List<ComponentType>
        {
            ComponentType.Cpu,
            ComponentType.Motherboard,
            ComponentType.Ram,
            ComponentType.Storage,
            ComponentType.PowerSupply,
            ComponentType.Case,
        };

        if (cpu is null || cpu.HasIntegratedGraphics != true) required.Add(ComponentType.Gpu);
        if (cpu?.RequiresCooler == true) required.Add(ComponentType.Cooler);

        return required;
    }

    public static IReadOnlyList<ComponentType> MissingTypes(IReadOnlyList<ComponentSnapshot> build)
    {
        var present = build.Select(x => x.ComponentType).ToHashSet();
        return RequiredTypes(build).Where(t => !present.Contains(t)).ToList();
    }

    public static IReadOnlyList<RuleFinding> Evaluate(IReadOnlyList<ComponentSnapshot> build, CompatibilityProfile profile)
    {
        var f = new List<RuleFinding>();

        var cpu = build.FirstOrDefault(x => x.ComponentType == ComponentType.Cpu);
        var mobo = build.FirstOrDefault(x => x.ComponentType == ComponentType.Motherboard);
        var psu = build.FirstOrDefault(x => x.ComponentType == ComponentType.PowerSupply);
        var box = build.FirstOrDefault(x => x.ComponentType == ComponentType.Case);
        var cooler = build.FirstOrDefault(x => x.ComponentType == ComponentType.Cooler);
        var rams = build.Where(x => x.ComponentType == ComponentType.Ram).ToList();
        var gpus = build.Where(x => x.ComponentType == ComponentType.Gpu).ToList();
        var storages = build.Where(x => x.ComponentType == ComponentType.Storage).ToList();

        // R1 — socket CPU vs placa
        if (cpu is not null && mobo is not null
            && !string.IsNullOrWhiteSpace(cpu.Socket) && !string.IsNullOrWhiteSpace(mobo.Socket)
            && !Eq(cpu.Socket, mobo.Socket))
        {
            f.Add(new RuleFinding(CompatibilityRuleCode.R1, CompatibilitySeverity.Incompatible,
                $"El {cpu.ShortName} es socket {cpu.Socket} y la {mobo.ShortName} es {mobo.Socket}: no encajan",
                new[] { cpu.ProductId, mobo.ProductId }));
        }

        // R2 — tipo de memoria RAM vs placa
        foreach (var ram in rams)
        {
            if (mobo is null || string.IsNullOrWhiteSpace(ram.MemoryType) || string.IsNullOrWhiteSpace(mobo.MemoryType)) continue;
            if (Eq(ram.MemoryType, mobo.MemoryType)) continue;
            f.Add(new RuleFinding(CompatibilityRuleCode.R2, CompatibilitySeverity.Incompatible,
                $"La {ram.ShortName} es {ram.MemoryType} y la {mobo.ShortName} usa {mobo.MemoryType}",
                new[] { ram.ProductId, mobo.ProductId }));
        }

        // R3 — el CPU tiene que soportar el tipo de memoria (pertenencia, no igualdad)
        foreach (var ram in rams)
        {
            if (cpu is null || string.IsNullOrWhiteSpace(cpu.MemoryType) || string.IsNullOrWhiteSpace(ram.MemoryType)) continue;
            if (SpecValues.CsvContains(cpu.MemoryType, ram.MemoryType)) continue;
            f.Add(new RuleFinding(CompatibilityRuleCode.R3, CompatibilitySeverity.Incompatible,
                $"El {cpu.ShortName} soporta {cpu.MemoryType} y la memoria es {ram.MemoryType}",
                new[] { cpu.ProductId, ram.ProductId }));
        }

        // R4 — modulos vs slots
        if (mobo?.MemorySlots is > 0 && rams.Count > 0)
        {
            var modules = rams.Sum(r => SpecValues.Or0(r.MemoryModules));
            if (modules > mobo.MemorySlots)
                f.Add(new RuleFinding(CompatibilityRuleCode.R4, CompatibilitySeverity.Incompatible,
                    $"Elegiste {modules} modulos de RAM y la {mobo.ShortName} tiene {mobo.MemorySlots} slots",
                    rams.Select(r => r.ProductId).Append(mobo.ProductId).ToList()));
        }

        // R5 — capacidad vs maximo de la placa
        if (mobo?.MaxMemoryGb is > 0 && rams.Count > 0)
        {
            var gb = rams.Sum(r => SpecValues.Or0(r.MemoryCapacityGb));
            if (gb > mobo.MaxMemoryGb)
                f.Add(new RuleFinding(CompatibilityRuleCode.R5, CompatibilitySeverity.Incompatible,
                    $"Son {gb}GB de RAM y la {mobo.ShortName} soporta hasta {mobo.MaxMemoryGb}GB",
                    rams.Select(r => r.ProductId).Append(mobo.ProductId).ToList()));
        }

        // R6 — form factor de la placa vs gabinete
        if (mobo is not null && box is not null
            && !string.IsNullOrWhiteSpace(mobo.FormFactor)
            && !SpecValues.CsvContains(box.SupportedFormFactors, mobo.FormFactor))
        {
            f.Add(new RuleFinding(CompatibilityRuleCode.R6, CompatibilitySeverity.Incompatible,
                $"El {box.ShortName} admite {box.SupportedFormFactors} y la placa es {mobo.FormFactor}",
                new[] { mobo.ProductId, box.ProductId }));
        }

        // R7 — largo de GPU vs gabinete
        if (box?.MaxGpuLengthMm is > 0)
        {
            foreach (var gpu in gpus.Where(g => SpecValues.Or0(g.LengthMm) > box.MaxGpuLengthMm))
                f.Add(new RuleFinding(CompatibilityRuleCode.R7, CompatibilitySeverity.Incompatible,
                    $"La {gpu.ShortName} mide {gpu.LengthMm}mm y en el {box.ShortName} entran {box.MaxGpuLengthMm}mm",
                    new[] { gpu.ProductId, box.ProductId }));
        }

        // R8 — altura de cooler vs gabinete
        if (box?.MaxCoolerHeightMm is > 0 && cooler is not null
            && SpecValues.Or0(cooler.HeightMm) > box.MaxCoolerHeightMm)
        {
            f.Add(new RuleFinding(CompatibilityRuleCode.R8, CompatibilitySeverity.Incompatible,
                $"El {cooler.ShortName} mide {cooler.HeightMm}mm de alto y el {box.ShortName} despeja {box.MaxCoolerHeightMm}mm",
                new[] { cooler.ProductId, box.ProductId }));
        }

        // R9 — socket soportado por el cooler
        if (cpu is not null && cooler is not null && !string.IsNullOrWhiteSpace(cpu.Socket)
            && !SpecValues.CsvContains(cooler.SupportedSockets, cpu.Socket))
        {
            f.Add(new RuleFinding(CompatibilityRuleCode.R9, CompatibilitySeverity.Incompatible,
                $"El {cooler.ShortName} soporta {cooler.SupportedSockets} y tu CPU es {cpu.Socket}",
                new[] { cpu.ProductId, cooler.ProductId }));
        }

        // R10 — disipacion del cooler vs TDP del CPU (advertencia)
        if (cpu?.TdpWatts is > 0 && cooler is not null && cooler.CoolerTdpRating is > 0
            && cooler.CoolerTdpRating < cpu.TdpWatts)
        {
            f.Add(new RuleFinding(CompatibilityRuleCode.R10, CompatibilitySeverity.Advertencia,
                $"El {cooler.ShortName} disipa {cooler.CoolerTdpRating}W y el {cpu.ShortName} tira {cpu.TdpWatts}W: va a hacer throttling",
                new[] { cpu.ProductId, cooler.ProductId }));
        }

        // R11 — watts de la fuente vs consumo estimado
        if (psu?.PowerWatts is > 0)
        {
            var draw = profile.EstimatedDrawWatts;
            var required = profile.RequiredPsuWatts;

            if (psu.PowerWatts < draw)
                f.Add(new RuleFinding(CompatibilityRuleCode.R11, CompatibilitySeverity.Incompatible,
                    $"La {psu.ShortName} da {psu.PowerWatts}W y el equipo consume unos {draw}W: no alcanza",
                    new[] { psu.ProductId }));
            else if (psu.PowerWatts < required)
                f.Add(new RuleFinding(CompatibilityRuleCode.R11, CompatibilitySeverity.Advertencia,
                    $"La {psu.ShortName} da {psu.PowerWatts}W; con margen se recomiendan {required}W",
                    new[] { psu.ProductId }));
        }

        // R12 — NVMe necesita slot M.2
        var nvme = storages.Where(s => Eq(s.StorageInterface, "NVMe")).ToList();
        if (nvme.Count > 0 && mobo is not null)
        {
            var slots = SpecValues.Or0(mobo.M2Slots);
            if (slots < 1)
                f.Add(new RuleFinding(CompatibilityRuleCode.R12, CompatibilitySeverity.Incompatible,
                    $"La {mobo.ShortName} no tiene slots M.2 y elegiste un SSD NVMe",
                    nvme.Select(s => s.ProductId).Append(mobo.ProductId).ToList()));
            else if (nvme.Count > slots)
                f.Add(new RuleFinding(CompatibilityRuleCode.R12, CompatibilitySeverity.Incompatible,
                    $"Elegiste {nvme.Count} discos NVMe y la {mobo.ShortName} tiene {slots} slot(s) M.2",
                    nvme.Select(s => s.ProductId).Append(mobo.ProductId).ToList()));
        }

        // R13 — velocidad de RAM por encima de lo que soporta la placa (advertencia)
        if (mobo?.MemorySpeedMhz is > 0)
        {
            foreach (var ram in rams.Where(r => SpecValues.Or0(r.MemorySpeedMhz) > mobo.MemorySpeedMhz))
                f.Add(new RuleFinding(CompatibilityRuleCode.R13, CompatibilitySeverity.Advertencia,
                    $"La {ram.ShortName} es de {ram.MemorySpeedMhz}MHz y la placa llega a {mobo.MemorySpeedMhz}MHz: va a funcionar a {mobo.MemorySpeedMhz}MHz",
                    new[] { ram.ProductId, mobo.ProductId }));
        }

        // R14 — sin graficos integrados y sin GPU
        if (cpu is not null && cpu.HasIntegratedGraphics != true && gpus.Count == 0)
        {
            f.Add(new RuleFinding(CompatibilityRuleCode.R14, CompatibilitySeverity.Advertencia,
                $"El {cpu.ShortName} no tiene graficos integrados: sin placa de video no vas a tener imagen",
                new[] { cpu.ProductId }));
        }

        // R15 — CPU sin cooler stock y build sin cooler
        if (cpu?.RequiresCooler == true && cooler is null)
        {
            f.Add(new RuleFinding(CompatibilityRuleCode.R15, CompatibilitySeverity.Advertencia,
                $"El {cpu.ShortName} viene sin cooler: hay que sumar uno",
                new[] { cpu.ProductId }));
        }

        // R16 — holguras ajustadas (dimensionales y de watts)
        if (box?.MaxGpuLengthMm is > 0)
        {
            foreach (var gpu in gpus)
            {
                var m = box.MaxGpuLengthMm.Value - SpecValues.Or0(gpu.LengthMm);
                if (m >= 0 && m < CompatibilityProfile.HolguraMinimaMm)
                    f.Add(new RuleFinding(CompatibilityRuleCode.R16, CompatibilitySeverity.Advertencia,
                        $"La {gpu.ShortName} entra en el {box.ShortName} por {m}mm: vas a pelear con los cables de alimentacion",
                        new[] { gpu.ProductId, box.ProductId }));
            }
        }

        if (box?.MaxCoolerHeightMm is > 0 && cooler is not null)
        {
            var m = box.MaxCoolerHeightMm.Value - SpecValues.Or0(cooler.HeightMm);
            if (m >= 0 && m < CompatibilityProfile.HolguraMinimaMm)
                f.Add(new RuleFinding(CompatibilityRuleCode.R16, CompatibilitySeverity.Advertencia,
                    $"El {cooler.ShortName} entra en el {box.ShortName} por {m}mm",
                    new[] { cooler.ProductId, box.ProductId }));
        }

        if (psu?.PowerWatts is > 0)
        {
            var m = psu.PowerWatts.Value - profile.RequiredPsuWatts;
            if (m >= 0 && m < CompatibilityProfile.HolguraMinimaWatts)
                f.Add(new RuleFinding(CompatibilityRuleCode.R16, CompatibilitySeverity.Advertencia,
                    $"La {psu.ShortName} queda con solo {m}W de margen sobre lo recomendado",
                    new[] { psu.ProductId }));
        }

        return f;
    }

    private static bool Eq(string? a, string? b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);
}
