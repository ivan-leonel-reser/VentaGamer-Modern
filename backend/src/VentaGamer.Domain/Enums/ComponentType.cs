namespace VentaGamer.Domain.Enums;

/// <summary>
/// Tipo de componente de PC. Se persiste como string (no como int) para que la BD
/// sea legible y para que un reordenamiento del enum no corrompa datos existentes.
/// </summary>
public enum ComponentType
{
    Cpu,
    Motherboard,
    Ram,
    Gpu,
    Storage,
    PowerSupply,
    Case,
    Cooler,
    /// <summary>No participa de las reglas de compatibilidad, si del presupuesto.</summary>
    Monitor,
    /// <summary>No participa de las reglas de compatibilidad, si del presupuesto.</summary>
    Peripheral,
}
