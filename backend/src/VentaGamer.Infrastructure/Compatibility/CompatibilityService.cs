using Microsoft.EntityFrameworkCore;
using VentaGamer.Application.Common;
using VentaGamer.Application.Compatibility;
using VentaGamer.Domain.Enums;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Compatibility;

/// <summary>
/// Implementacion del motor. Lo unico que hace de mas respecto del motor puro
/// (<see cref="CompatibilityProfile"/> + <see cref="CompatibilityRules"/>) es traer
/// los datos de la BD y armar DTOs: las reglas viven en el motor, no aca.
/// </summary>
public class CompatibilityService : ICompatibilityService
{
    private readonly AppDbContext _db;

    public CompatibilityService(AppDbContext db) => _db = db;

    public IReadOnlyList<string> SupportedUseCases => BudgetProfiles.UseCases;

    // ------------------------------------------------------------------
    // Carga
    // ------------------------------------------------------------------

    /// <summary>Tope de unidades por armado: alcanza para cualquier PC y acota el trabajo del motor.</summary>
    internal const int MaxBuildUnits = 40;

    /// <summary>
    /// Snapshots de los ids pedidos. Repetir un id es otra UNIDAD (dos kits de RAM, dos NVMe):
    /// antes se deduplicaba y R4/R5/R12 no veian las cantidades del carrito. Los productos sin
    /// spec no restringen; los dados de baja no se cargan (A10: el check es anonimo y devolvia su
    /// precio y stock).
    /// </summary>
    private async Task<List<ComponentSnapshot>> LoadAsync(IReadOnlyList<int> ids, CancellationToken ct)
    {
        if (ids.Count == 0) return new List<ComponentSnapshot>();
        if (ids.Count > MaxBuildUnits)
            throw new RequestValidationException($"Un armado puede tener hasta {MaxBuildUnits} unidades", "armado_muy_grande");

        var distinct = ids.Distinct().ToList();
        var specs = await _db.ProductSpecs.AsNoTracking()
            .Include(s => s.Product)
            .Where(s => distinct.Contains(s.ProductId) && s.Product.IsActive)
            .ToListAsync(ct);

        // Se respeta el orden en que el usuario los agrego: importa para el mensaje de conflicto.
        var byId = specs.ToDictionary(s => s.ProductId, SpecMapper.ToSnapshot);
        return ids.Where(byId.ContainsKey).Select(id => byId[id]).ToList();
    }

    /// <summary>Catalogo comprable de un tipo, con prefiltro SQL sobre los indices del motor.</summary>
    private async Task<List<ComponentSnapshot>> LoadPoolAsync(
        ComponentType type, CompatibilityProfile profile, decimal? maxPrice, CancellationToken ct)
    {
        var q = _db.ProductSpecs.AsNoTracking()
            .Include(s => s.Product)
            .Where(s => s.ComponentType == type && s.Product.IsActive && s.Product.Stock > 0);

        // Prefiltro traducible a SQL sobre (ComponentType, Socket) y (ComponentType, MemoryType):
        // baja el universo antes de aplicar el AND completo en memoria.
        if (profile.Socket is not null && type is ComponentType.Cpu or ComponentType.Motherboard)
            q = q.Where(s => s.Socket == profile.Socket);

        if (profile.MemoryType is not null && type is ComponentType.Ram or ComponentType.Motherboard)
            q = q.Where(s => s.MemoryType == profile.MemoryType);

        if (maxPrice is not null)
            q = q.Where(s => s.Product.Price <= maxPrice.Value);

        var rows = await q.ToListAsync(ct);
        return rows.Select(SpecMapper.ToSnapshot).ToList();
    }

    /// <summary>Todo el catalogo de componentes comprables (85 filas: entra comodo en memoria).</summary>
    private async Task<List<ComponentSnapshot>> LoadCatalogAsync(CancellationToken ct)
    {
        var rows = await _db.ProductSpecs.AsNoTracking()
            .Include(s => s.Product)
            .Where(s => s.Product.IsActive && s.Product.Stock > 0)
            .ToListAsync(ct);
        return rows.Select(SpecMapper.ToSnapshot).ToList();
    }

    // ------------------------------------------------------------------
    // Check
    // ------------------------------------------------------------------

    public async Task<BuildCheckResultDto> CheckAsync(IReadOnlyList<int> productIds, CancellationToken ct = default)
    {
        var build = await LoadAsync(productIds, ct);
        var profile = CompatibilityProfile.From(build);
        return BuildCheckResult(build, profile);
    }

    private static BuildCheckResultDto BuildCheckResult(List<ComponentSnapshot> build, CompatibilityProfile profile)
    {
        var findings = CompatibilityRules.Evaluate(build, profile);
        var violations = findings.Where(x => x.Severity == CompatibilitySeverity.Incompatible).Select(x => x.ToDto()).ToList();
        var warnings = findings.Where(x => x.Severity == CompatibilitySeverity.Advertencia).Select(x => x.ToDto()).ToList();
        var missing = CompatibilityRules.MissingTypes(build);

        var total = build.Sum(x => x.Price);
        var ok = violations.Count == 0 && profile.Conflicts.Count == 0;

        var summary = ok
            ? missing.Count == 0
                ? "Armado compatible y completo"
                : $"Armado compatible, pero falta: {string.Join(", ", missing.Select(SpecMapper.Label))}"
            : $"Hay {violations.Count + profile.Conflicts.Count} problema(s) de compatibilidad";

        return new BuildCheckResultDto(
            ok,
            violations,
            warnings,
            profile.Conflicts,
            missing.Select(t => t.ToString()).ToList(),
            build.Select(x => SpecMapper.ToBuildItem(x, false, profile.Explain(x))).ToList(),
            total,
            profile.EstimatedDrawWatts,
            profile.RequiredPsuWatts,
            profile.ToDto(),
            summary);
    }

    // ------------------------------------------------------------------
    // Candidatos
    // ------------------------------------------------------------------

    public async Task<IReadOnlyList<CandidateDto>> GetCandidatesAsync(
        ComponentType type,
        IReadOnlyList<int> contextProductIds,
        decimal? maxPrice = null,
        int take = 60,
        CancellationToken ct = default)
    {
        if (take < 1) take = 1;
        if (take > 200) take = 200;

        var context = await LoadAsync(contextProductIds, ct);
        var profile = CompatibilityProfile.From(context);
        var pool = await LoadPoolAsync(type, profile, maxPrice, ct);

        var chosenIds = context.Select(c => c.ProductId).ToHashSet();

        return pool
            .Where(p => !chosenIds.Contains(p.ProductId))
            .Where(profile.Satisfies)
            .OrderBy(p => p.Price)
            .Take(take)
            .Select(p => SpecMapper.ToCandidate(p, profile.Explain(p), profile.Clearance(p)))
            .ToList();
    }

    // ------------------------------------------------------------------
    // Recomendaciones (seccion 3.1)
    // ------------------------------------------------------------------

    /// <summary>
    /// Urgencia: primero el tipo sin el cual nada mas se puede decidir. Con una RAM en el
    /// carrito la placa va primero (fija socket + memoria) y recien despues el CPU.
    /// </summary>
    private static readonly ComponentType[] UrgencyOrder =
    {
        ComponentType.Motherboard,
        ComponentType.Cpu,
        ComponentType.Ram,
        ComponentType.Gpu,
        ComponentType.PowerSupply,
        ComponentType.Storage,
        ComponentType.Case,
        ComponentType.Cooler,
    };

    /// <summary>Indice de orden; los tipos que no arman PC (monitor, perifericos) van al final.</summary>
    private static int OrderIndex(ComponentType t)
    {
        var i = Array.IndexOf(UrgencyOrder, t);
        return i < 0 ? UrgencyOrder.Length : i;
    }

    public async Task<RecommendationsResultDto> GetRecommendationsAsync(
        int productId,
        IReadOnlyList<int> cartProductIds,
        decimal? budget = null,
        CancellationToken ct = default)
    {
        var ids = new List<int> { productId };
        ids.AddRange(cartProductIds.Where(id => id != productId));

        var context = await LoadAsync(ids, ct);
        var added = context.FirstOrDefault(c => c.ProductId == productId);

        if (added is null)
        {
            // El producto existe pero no es un componente (o no existe): no hay nada que recomendar.
            var title = await _db.Products.AsNoTracking()
                .Where(p => p.Id == productId).Select(p => p.Title).FirstOrDefaultAsync(ct)
                ?? throw new CompatibilityProductNotFoundException(productId);

            var emptyProfile = CompatibilityProfile.From(context);
            return new RecommendationsResultDto(productId, title, "-",
                Array.Empty<string>(), emptyProfile.Conflicts, Array.Empty<RecommendationGroupDto>(), emptyProfile.ToDto());
        }

        var profile = CompatibilityProfile.From(context);
        var missing = CompatibilityRules.MissingTypes(context);
        var reference = ReferenceBudget(context, budget);
        var chosenIds = context.Select(c => c.ProductId).ToHashSet();

        var groups = new List<RecommendationGroupDto>();
        foreach (var type in UrgencyOrder.Where(missing.Contains))
        {
            var pool = await LoadPoolAsync(type, profile, budget, ct);
            var target = reference * BudgetProfiles.TypicalShare(type);

            var options = pool
                .Where(p => !chosenIds.Contains(p.ProductId))
                .Where(profile.Satisfies)
                // Afinidad: primero lo que esta en el rango de precio del resto del armado
                // (no ofrecer una placa de $900 para una RAM de $60), despues stock y precio.
                .OrderBy(p => Math.Abs(p.Price - target))
                .ThenByDescending(p => p.Stock)
                .ThenBy(p => p.Price)
                .Take(3)
                .Select(p => SpecMapper.ToCandidate(p, profile.Explain(p), profile.Clearance(p)))
                .ToList();

            if (options.Count == 0) continue;

            groups.Add(new RecommendationGroupDto(
                type.ToString(), SpecMapper.Label(type), Array.IndexOf(UrgencyOrder, type), options));
        }

        return new RecommendationsResultDto(
            productId,
            added.Title,
            added.ComponentType.ToString(),
            missing.Select(t => t.ToString()).ToList(),
            profile.Conflicts,
            groups,
            profile.ToDto());
    }

    /// <summary>
    /// Presupuesto implicito del armado: si el usuario no lo declara, se deduce del precio
    /// de lo que ya eligio dividido por el peso tipico de ese tipo en una build.
    /// </summary>
    private static decimal ReferenceBudget(IReadOnlyList<ComponentSnapshot> context, decimal? budget)
    {
        if (budget is > 0) return budget.Value;

        var implied = context
            .Where(c => c.ComponentType is not (ComponentType.Monitor or ComponentType.Peripheral))
            .Select(c => c.Price / BudgetProfiles.TypicalShare(c.ComponentType))
            .ToList();

        return implied.Count == 0 ? 900m : implied.Average();
    }

    // ------------------------------------------------------------------
    // Build por presupuesto (seccion 3.2)
    // ------------------------------------------------------------------

    public async Task<BuildResultDto> BuildAsync(
        decimal budget,
        string useCase,
        IReadOnlyList<int> ownedProductIds,
        string? preferredBrand = null,
        CancellationToken ct = default)
    {
        var plan = BudgetProfiles.Resolve(useCase);
        var catalog = await LoadCatalogAsync(ct);
        var owned = await LoadAsync(ownedProductIds, ct);

        var notes = new List<string>();
        if (!BudgetProfiles.IsKnown(useCase) && !string.IsNullOrWhiteSpace(useCase))
            notes.Add($"No conozco el caso de uso '{useCase}', arme para {plan.Label}");

        // El greedy con reparacion es logica pura sobre snapshots: vive en BuildPlanner.
        var result = BuildPlanner.Plan(catalog, owned, budget, plan, preferredBrand);
        notes.AddRange(result.Notes);

        var finalBuild = owned.Concat(result.Chosen.Values).ToList();
        var finalProfile = CompatibilityProfile.From(finalBuild);
        var findings = CompatibilityRules.Evaluate(finalBuild, finalProfile);
        var missing = CompatibilityRules.MissingTypes(finalBuild);

        var toBuy = result.Chosen.Values.Sum(c => c.Price);
        var items = finalBuild
            .OrderBy(x => OrderIndex(x.ComponentType))
            .Select(x => SpecMapper.ToBuildItem(
                x,
                owned.Any(o => o.ProductId == x.ProductId),
                result.Reasons.TryGetValue(x.ComponentType, out var r) ? r : "Ya lo tenes: se usa como restriccion fija"))
            .ToList();

        var summary = missing.Count == 0
            ? $"Build para {plan.Label}: {toBuy:0.00} de {budget:0.00} (sobran {budget - toBuy:0.00})"
            : $"Build para {plan.Label} incompleta: falta {string.Join(", ", missing.Select(SpecMapper.Label))}";

        return new BuildResultDto(
            plan.UseCase,
            budget,
            toBuy,
            budget - toBuy,
            items,
            missing.Select(t => t.ToString()).ToList(),
            findings.Where(x => x.Severity == CompatibilitySeverity.Incompatible).Select(x => x.ToDto()).ToList(),
            findings.Where(x => x.Severity == CompatibilitySeverity.Advertencia).Select(x => x.ToDto()).ToList(),
            finalProfile.EstimatedDrawWatts,
            finalProfile.RequiredPsuWatts,
            notes,
            result.Iterations,
            summary);
    }


    // ------------------------------------------------------------------
    // Spec
    // ------------------------------------------------------------------

    public async Task<ProductSpecDto?> GetSpecAsync(int productId, CancellationToken ct = default)
    {
        var spec = await _db.ProductSpecs.AsNoTracking()
            .Include(s => s.Product)
            .FirstOrDefaultAsync(s => s.ProductId == productId && s.Product.IsActive, ct);

        return spec is null ? null : SpecMapper.ToDto(SpecMapper.ToSnapshot(spec));
    }
}
