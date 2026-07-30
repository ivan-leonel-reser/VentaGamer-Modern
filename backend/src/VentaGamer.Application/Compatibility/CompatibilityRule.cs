namespace VentaGamer.Application.Compatibility;

/// <summary>Identificador estable de cada regla, para poder mostrarla y testearla.</summary>
public enum CompatibilityRuleCode
{
    /// <summary>Cpu.Socket == Motherboard.Socket</summary>
    R1,
    /// <summary>Ram.MemoryType == Motherboard.MemoryType</summary>
    R2,
    /// <summary>Ram.MemoryType pertenece a Cpu.MemoryType</summary>
    R3,
    /// <summary>Ram.MemoryModules &lt;= Motherboard.MemorySlots</summary>
    R4,
    /// <summary>Ram.MemoryCapacityGb &lt;= Motherboard.MaxMemoryGb</summary>
    R5,
    /// <summary>Motherboard.FormFactor pertenece a Case.SupportedFormFactors</summary>
    R6,
    /// <summary>Gpu.LengthMm &lt;= Case.MaxGpuLengthMm</summary>
    R7,
    /// <summary>Cooler.HeightMm &lt;= Case.MaxCoolerHeightMm</summary>
    R8,
    /// <summary>Cpu.Socket pertenece a Cooler.SupportedSockets</summary>
    R9,
    /// <summary>Cooler.CoolerTdpRating &gt;= Cpu.TdpWatts</summary>
    R10,
    /// <summary>Psu.PowerWatts vs consumo estimado (x1.25)</summary>
    R11,
    /// <summary>Storage NVMe requiere Motherboard.M2Slots &gt;= 1</summary>
    R12,
    /// <summary>Ram.MemorySpeedMhz &gt; Motherboard.MemorySpeedMhz</summary>
    R13,
    /// <summary>CPU sin graficos integrados y build sin GPU</summary>
    R14,
    /// <summary>CPU que requiere cooler y build sin cooler</summary>
    R15,
    /// <summary>Holgura dimensional o de watts por debajo del minimo comodo</summary>
    R16,
}

public enum CompatibilitySeverity
{
    Compatible,
    Advertencia,
    Incompatible,
}

/// <summary>Catalogo estatico de reglas: titulo legible para UI y documentacion.</summary>
public static class CompatibilityRuleCatalog
{
    private static readonly IReadOnlyDictionary<CompatibilityRuleCode, string> Titles =
        new Dictionary<CompatibilityRuleCode, string>
        {
            [CompatibilityRuleCode.R1] = "El socket del procesador tiene que coincidir con el de la placa madre",
            [CompatibilityRuleCode.R2] = "El tipo de memoria de la RAM tiene que coincidir con el de la placa madre",
            [CompatibilityRuleCode.R3] = "El procesador tiene que soportar el tipo de memoria de la RAM",
            [CompatibilityRuleCode.R4] = "La cantidad de modulos no puede superar los slots de la placa",
            [CompatibilityRuleCode.R5] = "La capacidad de RAM no puede superar el maximo de la placa",
            [CompatibilityRuleCode.R6] = "El gabinete tiene que admitir el form factor de la placa",
            [CompatibilityRuleCode.R7] = "La placa de video tiene que entrar en el gabinete",
            [CompatibilityRuleCode.R8] = "El cooler tiene que entrar en el gabinete",
            [CompatibilityRuleCode.R9] = "El cooler tiene que soportar el socket del procesador",
            [CompatibilityRuleCode.R10] = "El cooler tiene que disipar el TDP del procesador",
            [CompatibilityRuleCode.R11] = "La fuente tiene que cubrir el consumo estimado con margen",
            [CompatibilityRuleCode.R12] = "Un disco NVMe necesita un slot M.2 en la placa",
            [CompatibilityRuleCode.R13] = "La placa tiene que soportar la velocidad de la RAM",
            [CompatibilityRuleCode.R14] = "Sin graficos integrados hace falta una placa de video",
            [CompatibilityRuleCode.R15] = "El procesador necesita un cooler aparte",
            [CompatibilityRuleCode.R16] = "Holgura ajustada (dimensiones o watts)",
        };

    public static string TitleOf(CompatibilityRuleCode code) =>
        Titles.TryGetValue(code, out var t) ? t : code.ToString();

    public static IReadOnlyDictionary<CompatibilityRuleCode, string> All => Titles;
}
