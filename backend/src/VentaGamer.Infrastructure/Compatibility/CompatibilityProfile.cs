using VentaGamer.Application.Compatibility;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Infrastructure.Compatibility;

/// <summary>
/// Perfil de restricciones derivado del contenido actual del carrito.
///
/// Dos propiedades no negociables (son las que hacen que el motor sirva):
///
/// 1) ACUMULATIVO: cada item agrega restricciones que se combinan con AND. Con un
///    i5-13600KF (LGA1700) + RAM DDR5 el universo de placas NO son las 4 LGA1700,
///    son las 2 que ademas son DDR5.
///
/// 2) BIDIRECCIONAL: toda restriccion dimensional vale en los dos sentidos. Un gabinete
///    impone techo al largo de GPU, y una GPU ya elegida impone piso a Case.MaxGpuLengthMm.
///    Omitir el sentido inverso es un error silencioso: seguirias ofreciendo gabinetes
///    de 315mm con una 4090 de 358mm en el carrito.
///
/// Es el equivalente C# de la clase <c>Constraints</c> de docs/validar_acumulativo.py,
/// que es la especificacion ejecutable de este comportamiento.
/// </summary>
public sealed class CompatibilityProfile
{
    /// <summary>Margen por debajo del cual avisamos "entra, pero justo".</summary>
    public const int HolguraMinimaMm = 15;

    /// <summary>Margen de watts por debajo del cual avisamos que la fuente queda al limite.</summary>
    public const int HolguraMinimaWatts = 80;

    /// <summary>Consumo fijo de plataforma: placa, RAM, discos y ventiladores.</summary>
    public const int ConsumoPlataformaWatts = 75;

    /// <summary>Margen de seguridad sobre el consumo estimado (R11).</summary>
    public const double MargenPsu = 1.25;

    public string? Socket { get; private set; }
    public string? MemoryType { get; private set; }
    public string? MotherboardFormFactor { get; private set; }

    /// <summary>Form factors que admite el gabinete elegido. Vacio = sin gabinete.</summary>
    public IReadOnlyList<string> CaseFormFactors { get; private set; } = Array.Empty<string>();

    public int? MaxGpuLengthMm { get; private set; }
    public int MinGpuLengthMm { get; private set; }
    public int? MaxCoolerHeightMm { get; private set; }
    public int MinCoolerHeightMm { get; private set; }

    /// <summary>Watts que la fuente TIENE que cubrir (piso).</summary>
    public int RequiredPsuWatts { get; private set; }

    /// <summary>Watts de la fuente ya elegida (techo para lo que se puede agregar).</summary>
    public int? ChosenPsuWatts { get; private set; }

    /// <summary>Velocidad maxima de memoria soportada por la placa elegida.</summary>
    public int? MaxMemorySpeedMhz { get; private set; }

    public bool NeedsM2Slot { get; private set; }
    public int? MotherboardM2Slots { get; private set; }

    /// <summary>Discos NVMe ya elegidos (cada unidad ocupa un slot M.2).</summary>
    public int NvmeCount { get; private set; }

    /// <summary>Modulos y GB de RAM ya elegidos (R4/R5 en sentido candidato).</summary>
    public int RamModules { get; private set; }
    public int RamCapacityGb { get; private set; }
    public int? MotherboardMemorySlots { get; private set; }
    public int? MotherboardMaxMemoryGb { get; private set; }

    /// <summary>Sockets que soporta el cooler elegido: restringe CPU y placa (bidireccional R9).</summary>
    public IReadOnlyList<string> CoolerSockets { get; private set; } = Array.Empty<string>();

    /// <summary>Disipacion del cooler elegido: techo para el TDP del CPU (bidireccional R10).</summary>
    public int? CoolerTdpRating { get; private set; }

    public int CpuTdpWatts { get; private set; }

    /// <summary>Suma de TODAS las GPUs (antes solo contaba la ultima).</summary>
    public int GpuTdpWatts { get; private set; }

    /// <summary>CPU + GPU + plataforma, sin margen.</summary>
    public int EstimatedDrawWatts => CpuTdpWatts + GpuTdpWatts + ConsumoPlataformaWatts;

    /// <summary>Conflictos entre items YA presentes en el carrito.</summary>
    public IReadOnlyList<string> Conflicts => _conflicts;

    public IReadOnlyList<ComponentSnapshot> Items { get; private set; } = Array.Empty<ComponentSnapshot>();

    public IReadOnlySet<ComponentType> PresentTypes { get; private set; } = new HashSet<ComponentType>();

    private readonly List<string> _conflicts = new();

    // Quien fijo cada restriccion: se usa para redactar el motivo en castellano.
    private ComponentSnapshot? _socketSource;
    private ComponentSnapshot? _memoryTypeSource;
    private ComponentSnapshot? _caseItem;
    private ComponentSnapshot? _gpuItem;
    private ComponentSnapshot? _coolerItem;
    private ComponentSnapshot? _psuItem;
    private ComponentSnapshot? _moboItem;
    private ComponentSnapshot? _cpuItem;

    private CompatibilityProfile() { }

    public static CompatibilityProfile From(IEnumerable<ComponentSnapshot> cart)
    {
        var p = new CompatibilityProfile();
        var items = cart.ToList();
        p.Items = items;
        p.PresentTypes = items.Select(i => i.ComponentType).ToHashSet();

        // Para los tipos "uno por PC" (CPU, placa, gabinete, fuente, cooler) manda el PRIMERO, igual
        // que en CompatibilityRules.Evaluate. Antes el perfil se quedaba con el ultimo y las reglas
        // con el primero: el filtro y el veredicto podian contradecirse (A8).
        foreach (var it in items)
        {
            switch (it.ComponentType)
            {
                case ComponentType.Cpu:
                    p.FixSocket(it.Socket, it);
                    if (p._cpuItem is not null) break;
                    p._cpuItem = it;
                    // Caso especial: un i5-12400F declara "DDR4,DDR5". Ese CPU NO fija el tipo
                    // de memoria (lo define la placa); solo restringe cuando el valor es unico.
                    var mts = SpecValues.Csv(it.MemoryType);
                    if (mts.Count == 1) p.FixMemoryType(mts[0], it);
                    p.CpuTdpWatts = SpecValues.Or0(it.TdpWatts);
                    break;

                case ComponentType.Ram:
                    p.FixMemoryType(it.MemoryType, it);
                    p.RamModules += SpecValues.Or0(it.MemoryModules);
                    p.RamCapacityGb += SpecValues.Or0(it.MemoryCapacityGb);
                    break;

                case ComponentType.Motherboard:
                    p.FixSocket(it.Socket, it);
                    p.FixMemoryType(it.MemoryType, it);
                    p.FixMotherboardFormFactor(it.FormFactor, it);
                    if (p._moboItem is not null) break;
                    p._moboItem = it;
                    p.MaxMemorySpeedMhz = it.MemorySpeedMhz;
                    p.MotherboardM2Slots = it.M2Slots;
                    p.MotherboardMemorySlots = it.MemorySlots;
                    p.MotherboardMaxMemoryGb = it.MaxMemoryGb;
                    break;

                case ComponentType.Case:
                    if (p._caseItem is not null) break;
                    p._caseItem = it;
                    p.CaseFormFactors = SpecValues.Csv(it.SupportedFormFactors);
                    p.MaxGpuLengthMm = it.MaxGpuLengthMm;
                    p.MaxCoolerHeightMm = it.MaxCoolerHeightMm;
                    break;

                case ComponentType.Gpu:
                    p._gpuItem ??= it;
                    p.MinGpuLengthMm = Math.Max(p.MinGpuLengthMm, SpecValues.Or0(it.LengthMm));
                    p.RequiredPsuWatts = Math.Max(p.RequiredPsuWatts, SpecValues.Or0(it.RecommendedPsuWatts));
                    p.GpuTdpWatts += SpecValues.Or0(it.TdpWatts);
                    break;

                case ComponentType.Cooler:
                    if (p._coolerItem is not null) break;
                    p._coolerItem = it;
                    p.MinCoolerHeightMm = SpecValues.Or0(it.HeightMm);
                    p.CoolerSockets = SpecValues.Csv(it.SupportedSockets);
                    p.CoolerTdpRating = it.CoolerTdpRating;
                    break;

                case ComponentType.PowerSupply:
                    if (p._psuItem is not null) break;
                    p._psuItem = it;
                    p.ChosenPsuWatts = it.PowerWatts;
                    break;

                case ComponentType.Storage:
                    if (string.Equals(it.StorageInterface, "NVMe", StringComparison.OrdinalIgnoreCase))
                    {
                        p.NeedsM2Slot = true;
                        p.NvmeCount++;
                    }
                    break;
            }
        }

        // Consumo estimado con 25% de margen. Trunca (no redondea) igual que la spec ejecutable.
        p.RequiredPsuWatts = Math.Max(p.RequiredPsuWatts, (int)(p.EstimatedDrawWatts * MargenPsu));

        p.DetectConflicts();
        return p;
    }

    /// <summary>Conflictos dimensionales / electricos entre items ya presentes.</summary>
    private void DetectConflicts()
    {
        if (MaxGpuLengthMm is > 0 && MinGpuLengthMm > MaxGpuLengthMm)
            _conflicts.Add($"la placa de video mide {MinGpuLengthMm}mm y el gabinete admite {MaxGpuLengthMm}mm");

        if (MaxCoolerHeightMm is > 0 && MinCoolerHeightMm > MaxCoolerHeightMm)
            _conflicts.Add($"el cooler mide {MinCoolerHeightMm}mm de alto y el gabinete admite {MaxCoolerHeightMm}mm");

        if (CaseFormFactors.Count > 0 && MotherboardFormFactor is not null
            && !CaseFormFactors.Contains(MotherboardFormFactor, StringComparer.OrdinalIgnoreCase))
            _conflicts.Add($"el gabinete no acepta placas {MotherboardFormFactor}");

        if (ChosenPsuWatts is > 0 && ChosenPsuWatts < RequiredPsuWatts)
            _conflicts.Add($"la fuente de {ChosenPsuWatts}W queda corta: se estiman {RequiredPsuWatts}W");

        if (Socket is not null && CoolerSockets.Count > 0 && !CoolerSockets.Contains(Socket, StringComparer.OrdinalIgnoreCase))
            _conflicts.Add($"el cooler no soporta el socket {Socket}");

        if (MotherboardMemorySlots is > 0 && RamModules > MotherboardMemorySlots)
            _conflicts.Add($"son {RamModules} modulos de RAM y la placa tiene {MotherboardMemorySlots} slots");

        if (MotherboardMaxMemoryGb is > 0 && RamCapacityGb > MotherboardMaxMemoryGb)
            _conflicts.Add($"son {RamCapacityGb}GB de RAM y la placa soporta {MotherboardMaxMemoryGb}GB");

        if (MotherboardM2Slots is { } m2 && NvmeCount > m2)
            _conflicts.Add($"son {NvmeCount} discos NVMe y la placa tiene {m2} slot(s) M.2");
    }

    private void FixSocket(string? value, ComponentSnapshot src)
    {
        if (string.IsNullOrWhiteSpace(value)) return;
        if (Socket is not null && !string.Equals(Socket, value, StringComparison.OrdinalIgnoreCase))
        {
            _conflicts.Add($"{src.Title} necesita socket {value} pero el carrito ya fijo socket {Socket}");
            return;
        }
        Socket = value;
        _socketSource ??= src;
    }

    private void FixMemoryType(string? value, ComponentSnapshot src)
    {
        if (string.IsNullOrWhiteSpace(value)) return;
        if (MemoryType is not null && !string.Equals(MemoryType, value, StringComparison.OrdinalIgnoreCase))
        {
            _conflicts.Add($"{src.Title} necesita memoria {value} pero el carrito ya fijo memoria {MemoryType}");
            return;
        }
        MemoryType = value;
        _memoryTypeSource ??= src;
    }

    private void FixMotherboardFormFactor(string? value, ComponentSnapshot src)
    {
        if (string.IsNullOrWhiteSpace(value)) return;
        if (MotherboardFormFactor is not null && !string.Equals(MotherboardFormFactor, value, StringComparison.OrdinalIgnoreCase))
        {
            _conflicts.Add($"{src.Title} necesita formato {value} pero el carrito ya fijo formato {MotherboardFormFactor}");
            return;
        }
        MotherboardFormFactor = value;
    }

    // ------------------------------------------------------------------
    // Filtrado de candidatos
    // ------------------------------------------------------------------

    /// <summary>
    /// True si el candidato satisface TODAS las restricciones acumuladas.
    /// Espejo exacto de <c>candidates()</c> de la spec ejecutable.
    /// </summary>
    public bool Satisfies(ComponentSnapshot p)
    {
        switch (p.ComponentType)
        {
            case ComponentType.Motherboard:
                if (Socket is not null && !Eq(p.Socket, Socket)) return false;
                if (MemoryType is not null && !Eq(p.MemoryType, MemoryType)) return false;
                if (CaseFormFactors.Count > 0
                    && !CaseFormFactors.Contains(p.FormFactor ?? "", StringComparer.OrdinalIgnoreCase)) return false;
                // R12: un slot M.2 por cada NVMe ya elegido (antes alcanzaba con tener uno).
                if (NvmeCount > 0 && SpecValues.Or0(p.M2Slots) < NvmeCount) return false;
                // R4/R5 en sentido inverso: la placa tiene que alojar la RAM ya elegida.
                if (RamModules > 0 && p.MemorySlots is > 0 && p.MemorySlots < RamModules) return false;
                if (RamCapacityGb > 0 && p.MaxMemoryGb is > 0 && p.MaxMemoryGb < RamCapacityGb) return false;
                // R9 en sentido inverso: con el cooler elegido, el socket de la placa tiene que estar soportado.
                if (CoolerSockets.Count > 0 && !SpecValues.CsvContains(string.Join(',', CoolerSockets), p.Socket)) return false;
                return true;

            case ComponentType.Cpu:
                if (Socket is not null && !Eq(p.Socket, Socket)) return false;
                // Pertenencia, nunca igualdad: "DDR4,DDR5" soporta ambas.
                if (MemoryType is not null && !SpecValues.CsvContains(p.MemoryType, MemoryType)) return false;
                // Bidireccional R9/R10: el cooler ya elegido restringe el CPU (antes solo al reves).
                if (CoolerSockets.Count > 0 && !SpecValues.CsvContains(string.Join(',', CoolerSockets), p.Socket)) return false;
                if (CoolerTdpRating is > 0 && SpecValues.Or0(p.TdpWatts) > CoolerTdpRating) return false;
                if (ChosenPsuWatts is > 0)
                {
                    var draw = SpecValues.Or0(p.TdpWatts) + GpuTdpWatts + ConsumoPlataformaWatts;
                    if (ChosenPsuWatts < draw * MargenPsu) return false;
                }
                return true;

            case ComponentType.Ram:
                if (MemoryType is not null && !Eq(p.MemoryType, MemoryType)) return false;
                // R4/R5 aplicados al candidato: antes se ofrecia un kit de 4 modulos para una placa
                // ITX de 2 slots, o 128GB para una que soporta 64GB.
                if (MotherboardMemorySlots is > 0 && RamModules + SpecValues.Or0(p.MemoryModules) > MotherboardMemorySlots) return false;
                if (MotherboardMaxMemoryGb is > 0 && RamCapacityGb + SpecValues.Or0(p.MemoryCapacityGb) > MotherboardMaxMemoryGb) return false;
                return true;

            case ComponentType.Gpu:
                if (MaxGpuLengthMm is > 0 && SpecValues.Or0(p.LengthMm) > MaxGpuLengthMm) return false;
                if (ChosenPsuWatts is > 0)
                {
                    // La fuente ya elegida limita que GPU se puede sugerir (sentido inverso de R11),
                    // sumando las GPUs que ya estan (multi-GPU).
                    var draw = CpuTdpWatts + GpuTdpWatts + SpecValues.Or0(p.TdpWatts) + ConsumoPlataformaWatts;
                    var needed = Math.Max(draw * MargenPsu, SpecValues.Or0(p.RecommendedPsuWatts));
                    if (ChosenPsuWatts < needed) return false;
                }
                return true;

            case ComponentType.Case:
                if (MotherboardFormFactor is not null
                    && !SpecValues.CsvContains(p.SupportedFormFactors, MotherboardFormFactor)) return false;
                // Bidireccional: la GPU ya elegida impone piso al gabinete.
                if (MinGpuLengthMm > 0 && SpecValues.Or0(p.MaxGpuLengthMm) < MinGpuLengthMm) return false;
                // Bidireccional: el cooler ya elegido impone piso al despeje.
                if (MinCoolerHeightMm > 0 && SpecValues.Or0(p.MaxCoolerHeightMm) < MinCoolerHeightMm) return false;
                return true;

            case ComponentType.Cooler:
                if (Socket is not null && !SpecValues.CsvContains(p.SupportedSockets, Socket)) return false;
                if (MaxCoolerHeightMm is > 0 && SpecValues.Or0(p.HeightMm) > MaxCoolerHeightMm) return false;
                if (CpuTdpWatts > 0 && SpecValues.Or0(p.CoolerTdpRating) < CpuTdpWatts) return false;
                return true;

            case ComponentType.PowerSupply:
                if (RequiredPsuWatts > 0 && SpecValues.Or0(p.PowerWatts) < RequiredPsuWatts) return false;
                // Un gabinete que SOLO acepta MiniITX suele pedir formato SFX (o ATX corto).
                if (CaseFormFactors.Count == 1
                    && string.Equals(CaseFormFactors[0], "MiniITX", StringComparison.OrdinalIgnoreCase)
                    && !(Eq(p.FormFactor, "SFX") || Eq(p.FormFactor, "ATX"))) return false;
                return true;

            case ComponentType.Storage:
                // R12 en sentido candidato: hace falta un slot M.2 libre para cada NVMe.
                if (MotherboardM2Slots is { } slots
                    && string.Equals(p.StorageInterface, "NVMe", StringComparison.OrdinalIgnoreCase)
                    && NvmeCount + 1 > slots) return false;
                return true;

            default:
                // Monitor y Peripheral no participan de las reglas.
                return true;
        }
    }

    /// <summary>
    /// Avisos de holgura (R16): entra, pero apretado. No bloquea la venta, informa.
    /// Un armador sabe que 2mm de margen implica pelear con los cables; el sistema no lo oculta.
    /// </summary>
    public IReadOnlyList<string> Clearance(ComponentSnapshot p)
    {
        var avisos = new List<string>();

        switch (p.ComponentType)
        {
            case ComponentType.Case:
                if (MinGpuLengthMm > 0)
                {
                    var m = SpecValues.Or0(p.MaxGpuLengthMm) - MinGpuLengthMm;
                    if (m >= 0 && m < HolguraMinimaMm) avisos.Add($"la placa de video entra por {m}mm");
                }
                if (MinCoolerHeightMm > 0)
                {
                    var m = SpecValues.Or0(p.MaxCoolerHeightMm) - MinCoolerHeightMm;
                    if (m >= 0 && m < HolguraMinimaMm) avisos.Add($"el cooler entra por {m}mm");
                }
                break;

            case ComponentType.Gpu:
                if (MaxGpuLengthMm is > 0)
                {
                    var m = MaxGpuLengthMm.Value - SpecValues.Or0(p.LengthMm);
                    if (m >= 0 && m < HolguraMinimaMm) avisos.Add($"entra por {m}mm");
                }
                break;

            case ComponentType.Cooler:
                if (MaxCoolerHeightMm is > 0)
                {
                    var m = MaxCoolerHeightMm.Value - SpecValues.Or0(p.HeightMm);
                    if (m >= 0 && m < HolguraMinimaMm) avisos.Add($"entra por {m}mm");
                }
                break;

            case ComponentType.PowerSupply:
                if (RequiredPsuWatts > 0)
                {
                    var m = SpecValues.Or0(p.PowerWatts) - RequiredPsuWatts;
                    if (m >= 0 && m < HolguraMinimaWatts) avisos.Add($"solo {m}W de margen");
                }
                break;

            case ComponentType.Ram:
                if (MaxMemorySpeedMhz is > 0 && SpecValues.Or0(p.MemorySpeedMhz) > MaxMemorySpeedMhz)
                    avisos.Add($"funcionara a {MaxMemorySpeedMhz}MHz, no a {p.MemorySpeedMhz}MHz");
                break;
        }

        return avisos;
    }

    /// <summary>Motivo en castellano de por que el candidato es compatible con el carrito.</summary>
    public string Explain(ComponentSnapshot p)
    {
        var partes = new List<string>();

        switch (p.ComponentType)
        {
            case ComponentType.Motherboard:
                if (Socket is not null) partes.Add($"tiene socket {Socket} como tu {Source(_socketSource)}");
                if (MemoryType is not null) partes.Add($"acepta tu memoria {MemoryDescription()}");
                if (MotherboardFormFactorFits(p)) partes.Add($"es {p.FormFactor} y entra en tu {Source(_caseItem)}");
                if (NeedsM2Slot && p.M2Slots > 0) partes.Add($"tiene {p.M2Slots} slot(s) M.2 para tu SSD NVMe");
                break;

            case ComponentType.Cpu:
                if (Socket is not null) partes.Add($"es socket {Socket}, el de tu {Source(_socketSource)}");
                if (MemoryType is not null) partes.Add($"soporta memoria {MemoryType}");
                break;

            case ComponentType.Ram:
                if (MemoryType is not null) partes.Add($"es {MemoryType}, el tipo que pide tu {Source(_memoryTypeSource)}");
                if (p.MemorySlots is null && _moboItem?.MemorySlots is > 0 && p.MemoryModules is > 0)
                    partes.Add($"usa {p.MemoryModules} de los {_moboItem.MemorySlots} slots de la placa");
                break;

            case ComponentType.Gpu:
                if (MaxGpuLengthMm is > 0 && p.LengthMm is > 0)
                    partes.Add($"mide {p.LengthMm}mm y tu {Source(_caseItem)} admite hasta {MaxGpuLengthMm}mm");
                if (ChosenPsuWatts is > 0)
                    partes.Add($"tu fuente de {ChosenPsuWatts}W le alcanza");
                break;

            case ComponentType.Case:
                if (MotherboardFormFactor is not null) partes.Add($"admite placas {MotherboardFormFactor}");
                if (MinGpuLengthMm > 0)
                    partes.Add($"tiene {p.MaxGpuLengthMm}mm para los {MinGpuLengthMm}mm de tu {Source(_gpuItem)}");
                if (MinCoolerHeightMm > 0)
                    partes.Add($"despeja {p.MaxCoolerHeightMm}mm para tu cooler de {MinCoolerHeightMm}mm");
                break;

            case ComponentType.Cooler:
                if (Socket is not null) partes.Add($"soporta el socket {Socket} de tu {Source(_socketSource)}");
                if (CpuTdpWatts > 0) partes.Add($"disipa {p.CoolerTdpRating}W y tu CPU tira {CpuTdpWatts}W");
                if (MaxCoolerHeightMm is > 0) partes.Add($"mide {p.HeightMm}mm y en tu gabinete entran {MaxCoolerHeightMm}mm");
                break;

            case ComponentType.PowerSupply:
                partes.Add($"da {p.PowerWatts}W y el armado necesita {RequiredPsuWatts}W");
                if (!string.IsNullOrWhiteSpace(p.EfficiencyRating)) partes.Add($"certificacion {p.EfficiencyRating}");
                break;

            case ComponentType.Storage:
                if (!string.IsNullOrWhiteSpace(p.StorageInterface))
                    partes.Add($"es {p.StorageInterface}" + (MotherboardM2Slots is > 0 && p.StorageInterface == "NVMe"
                        ? $" y tu placa tiene {MotherboardM2Slots} slot(s) M.2" : ""));
                break;

            case ComponentType.Monitor:
            case ComponentType.Peripheral:
                partes.Add("no depende del armado: se lleva bien con cualquier PC");
                break;
        }

        if (partes.Count == 0) return "Sin restricciones activas todavia: es compatible con cualquier armado";
        return "Compatible: " + string.Join("; ", partes);
    }

    private bool MotherboardFormFactorFits(ComponentSnapshot p) =>
        CaseFormFactors.Count > 0 && p.FormFactor is not null;

    private string MemoryDescription()
    {
        if (_memoryTypeSource is { ComponentType: ComponentType.Ram } ram)
            return ram.MemorySpeedMhz is > 0 ? $"{MemoryType} {ram.MemorySpeedMhz}" : MemoryType!;
        return MemoryType!;
    }

    private static string Source(ComponentSnapshot? s) => s?.ShortName ?? "armado actual";

    private static bool Eq(string? a, string? b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    /// <summary>Resumen de una linea, util para logs y para el chatbot.</summary>
    public string Summary()
    {
        var partes = new List<string>();
        if (Socket is not null) partes.Add($"socket={Socket}");
        if (MemoryType is not null) partes.Add($"memoria={MemoryType}");
        if (MotherboardFormFactor is not null) partes.Add($"formFactor={MotherboardFormFactor}");
        if (MaxGpuLengthMm is > 0) partes.Add($"GPU<={MaxGpuLengthMm}mm");
        if (MinGpuLengthMm > 0) partes.Add($"GPU>={MinGpuLengthMm}mm");
        if (MaxCoolerHeightMm is > 0) partes.Add($"cooler<={MaxCoolerHeightMm}mm");
        if (MinCoolerHeightMm > 0) partes.Add($"cooler>={MinCoolerHeightMm}mm");
        if (RequiredPsuWatts > 0) partes.Add($"PSU>={RequiredPsuWatts}W");
        if (ChosenPsuWatts is > 0) partes.Add($"PSU elegida={ChosenPsuWatts}W");
        if (NeedsM2Slot) partes.Add(NvmeCount > 1 ? $"necesita {NvmeCount} slots M.2" : "necesita slot M.2");
        if (RamModules > 0) partes.Add($"RAM={RamModules} modulo(s)/{RamCapacityGb}GB");
        if (CoolerSockets.Count > 0) partes.Add($"cooler soporta {string.Join('/', CoolerSockets)}");
        return partes.Count == 0 ? "(sin restricciones)" : string.Join(" | ", partes);
    }

    public ConstraintProfileDto ToDto() => new(
        Socket,
        MemoryType,
        MotherboardFormFactor,
        CaseFormFactors,
        MaxGpuLengthMm,
        MinGpuLengthMm > 0 ? MinGpuLengthMm : null,
        MaxCoolerHeightMm,
        MinCoolerHeightMm > 0 ? MinCoolerHeightMm : null,
        MaxMemorySpeedMhz,
        RequiredPsuWatts,
        ChosenPsuWatts,
        NeedsM2Slot,
        EstimatedDrawWatts,
        PresentTypes.Select(t => t.ToString()).OrderBy(t => t).ToList(),
        Summary());
}
