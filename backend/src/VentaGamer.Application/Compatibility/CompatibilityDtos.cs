using System.ComponentModel.DataAnnotations;

namespace VentaGamer.Application.Compatibility;

/// <summary>Ficha tecnica completa (GET /api/products/{id}/spec).</summary>
public record ProductSpecDto(
    int ProductId,
    string Title,
    string ComponentType,
    string Brand,
    string Model,
    string? Description,
    string? Socket,
    string? MemoryType,
    int? MemorySpeedMhz,
    int? MemoryCapacityGb,
    int? MemoryModules,
    int? MemorySlots,
    int? MaxMemoryGb,
    string? FormFactor,
    string? SupportedFormFactors,
    string? Chipset,
    int? TdpWatts,
    int? RecommendedPsuWatts,
    int? PowerWatts,
    string? EfficiencyRating,
    bool? HasIntegratedGraphics,
    bool? RequiresCooler,
    int? Cores,
    int? Threads,
    decimal? BoostClockGhz,
    int? VramGb,
    int? LengthMm,
    int? HeightMm,
    int? CoolerTdpRating,
    string? SupportedSockets,
    int? MaxGpuLengthMm,
    int? MaxCoolerHeightMm,
    string? StorageInterface,
    int? StorageCapacityGb,
    int? M2Slots,
    int? SataPorts,
    string? PcieVersion,
    IReadOnlyList<SpecChipDto> Chips
);

/// <summary>Dato corto para mostrar en la card del catalogo ("Socket: AM4").</summary>
public record SpecChipDto(string Label, string Value);

/// <summary>Resultado de evaluar una regla concreta sobre una build.</summary>
public record RuleFindingDto(
    string Code,
    string Rule,
    string Severity,
    string Message,
    IReadOnlyList<int> ProductIds
);

/// <summary>
/// Perfil de restricciones acumuladas por el carrito. Se devuelve para que la UI
/// pueda mostrar "ya fijaste AM4 + DDR4" sin recalcular nada.
/// </summary>
public record ConstraintProfileDto(
    string? Socket,
    string? MemoryType,
    string? MotherboardFormFactor,
    IReadOnlyList<string> CaseFormFactors,
    int? MaxGpuLengthMm,
    int? MinGpuLengthMm,
    int? MaxCoolerHeightMm,
    int? MinCoolerHeightMm,
    int? MaxMemorySpeedMhz,
    int RequiredPsuWatts,
    int? ChosenPsuWatts,
    bool NeedsM2Slot,
    int EstimatedDrawWatts,
    IReadOnlyList<string> PresentTypes,
    string Summary
);

/// <summary>Veredicto de una build completa (POST /api/compatibility/check).</summary>
public record BuildCheckResultDto(
    bool IsCompatible,
    IReadOnlyList<RuleFindingDto> Violations,
    IReadOnlyList<RuleFindingDto> Warnings,
    IReadOnlyList<string> Conflicts,
    IReadOnlyList<string> MissingTypes,
    IReadOnlyList<BuildItemDto> Items,
    decimal Total,
    int EstimatedWatts,
    int RecommendedPsuWatts,
    ConstraintProfileDto Profile,
    string Summary
);

/// <summary>Candidato compatible con el contexto actual.</summary>
public record CandidateDto(
    int ProductId,
    string Title,
    string Category,
    string ComponentType,
    string Brand,
    string Model,
    decimal Price,
    int Stock,
    string? ImageUrl,
    string Reason,
    IReadOnlyList<string> Warnings,
    IReadOnlyList<SpecChipDto> Chips
);

public record RecommendationGroupDto(
    string ComponentType,
    string Label,
    int Priority,
    IReadOnlyList<CandidateDto> Options
);

public record RecommendationsResultDto(
    int ProductId,
    string ProductTitle,
    string ComponentType,
    IReadOnlyList<string> MissingTypes,
    IReadOnlyList<string> Conflicts,
    IReadOnlyList<RecommendationGroupDto> Groups,
    ConstraintProfileDto Profile
);

public record BuildItemDto(
    string ComponentType,
    int ProductId,
    string Title,
    string Brand,
    string Model,
    decimal Price,
    int Stock,
    string? ImageUrl,
    bool AlreadyOwned,
    string Reason
);

public record BuildResultDto(
    string UseCase,
    decimal Budget,
    decimal Total,
    decimal Remaining,
    IReadOnlyList<BuildItemDto> Items,
    IReadOnlyList<string> MissingTypes,
    IReadOnlyList<RuleFindingDto> Violations,
    IReadOnlyList<RuleFindingDto> Warnings,
    int EstimatedWatts,
    int RecommendedPsuWatts,
    IReadOnlyList<string> Notes,
    int RepairIterations,
    string Summary
);

/// <summary>Una opcion del optimizador: el armado y su utilidad (Σ share·ln(precio)).</summary>
public record OptimizedOptionDto(int Rank, double Score, BuildResultDto Build);

/// <summary>
/// Metricas de la busqueda (para la ley de Amdahl): nodos visitados y podados, workers, unidades
/// de trabajo paralelas, tiempo total y la parte secuencial.
/// </summary>
public record OptimizerStatsDto(long NodesExplored, long Pruned, int Workers, int WorkItems,
    double ElapsedMs, double SequentialMs, bool Exhaustive);

/// <summary>
/// <c>GreedyScore</c>: utilidad del armado del greedy con la misma funcion; si el optimo la supera,
/// <c>ImprovementPct</c> dice por cuanto.
/// </summary>
public record OptimizeResultDto(IReadOnlyList<OptimizedOptionDto> Options, double GreedyScore, double? ImprovementPct,
    OptimizerStatsDto Stats);

// ---------- Requests ----------

public record CheckBuildRequest(
    [Required(ErrorMessage = "Hay que mandar al menos un producto")]
    [MaxLength(40, ErrorMessage = "Un armado puede tener hasta 40 unidades")]
    int[] ProductIds
);

public record BuildRequest(
    [Range(1, 100000000, ErrorMessage = "El presupuesto tiene que ser mayor a 0")]
    decimal Budget,

    [StringLength(20, ErrorMessage = "El caso de uso no puede superar 20 caracteres")]
    string? UseCase,

    [MaxLength(40, ErrorMessage = "Hasta 40 componentes propios")]
    int[]? OwnedProductIds,

    [StringLength(40, ErrorMessage = "La marca no puede superar 40 caracteres")]
    string? PreferredBrand
);

/// <summary>Match de un texto libre ("tengo un ryzen 5 5600") contra el catalogo.</summary>
public record ComponentMatchDto(
    string Query,
    bool Found,
    int? ProductId,
    string? Title,
    string? ComponentType,
    decimal? Price,
    int? Stock,
    double Score,
    string Message
);

public record OptimizeBuildRequest(
    [Range(1, 100000000, ErrorMessage = "El presupuesto tiene que ser mayor a 0")]
    decimal Budget,

    [StringLength(20, ErrorMessage = "El caso de uso no puede superar 20 caracteres")]
    string? UseCase,

    [MaxLength(20, ErrorMessage = "Hasta 20 componentes propios")]
    int[]? OwnedProductIds,

    [Range(1, 5, ErrorMessage = "Entre 1 y 5 opciones")]
    int Top = 3,

    bool Parallel = true
);
