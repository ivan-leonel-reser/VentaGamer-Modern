using VentaGamer.Application.Compatibility;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Infrastructure.Compatibility;

/// <summary>Resultado del greedy: que se eligio, por que, y que hubo que reparar.</summary>
public sealed record BuildPlanResult(
    IReadOnlyDictionary<ComponentType, ComponentSnapshot> Chosen,
    IReadOnlyDictionary<ComponentType, string> Reasons,
    IReadOnlyList<string> Notes,
    ComponentType? Failed,
    int Iterations);

/// <summary>
/// Greedy con reparacion (seccion 3.2 de la spec). Es logica pura sobre snapshots:
/// no toca la BD, asi se puede correr en memoria contra el catalogo.
///
/// 1. Se reparte el presupuesto por porcentajes segun el caso de uso.
/// 2. Se elige el ancla (GPU en gaming, CPU en oficina/edicion) dentro de su franja.
/// 3. Cada paso siguiente solo ve candidatos que satisfacen el perfil acumulado.
/// 4. Antes de gastar se RESERVA lo minimo que van a costar los pasos que faltan. Sin esa
///    reserva el greedy se come el presupuesto en los primeros pasos y llega sin plata al
///    gabinete: era exactamente el sintoma que dejaba builds incompletas.
/// 5. Si aun asi un paso se queda sin candidatos, se libera plata bajando de gama al
///    componente con mayor sobrante relativo y se reintenta (maximo 3 iteraciones).
/// </summary>
public static class BuildPlanner
{
    public const int MaxRepairIterations = 3;

    /// <summary>Tolerancia sobre la franja: 15% de mas antes de considerarla excedida.</summary>
    internal const decimal BandTolerance = 1.15m;

    /// <summary>Cuanto se recorta la franja del componente que se baja de gama al reparar.</summary>
    internal const decimal RepairFactor = 0.6m;

    /// <summary>Orden canonico de decision. El ancla se antepone en <see cref="OrderedSteps"/>.</summary>
    private static readonly ComponentType[] CanonicalOrder =
    {
        ComponentType.Cpu,
        ComponentType.Motherboard,
        ComponentType.Ram,
        ComponentType.Gpu,
        ComponentType.Cooler,
        ComponentType.Storage,
        // La fuente va despues de la GPU (necesita su consumo) y el gabinete ultimo:
        // tiene que entrarle la GPU y el cooler ya elegidos.
        ComponentType.PowerSupply,
        ComponentType.Case,
    };

    public static BuildPlanResult Plan(
        IReadOnlyList<ComponentSnapshot> catalog,
        IReadOnlyList<ComponentSnapshot> owned,
        decimal budget,
        BudgetProfile plan,
        string? preferredBrand = null)
    {
        var steps = OrderedSteps(plan);
        var multiplier = new Dictionary<ComponentType, decimal>();
        var repaired = new HashSet<ComponentType>();
        var chosen = new Dictionary<ComponentType, ComponentSnapshot>();
        var reasons = new Dictionary<ComponentType, string>();
        var notes = new List<string>();

        ComponentType? failed = null;
        var iterations = 0;

        for (var iter = 0; iter <= MaxRepairIterations; iter++)
        {
            iterations = iter;
            chosen.Clear();
            reasons.Clear();
            failed = null;

            for (var i = 0; i < steps.Count; i++)
            {
                var step = steps[i];
                if (!IsEligible(step, plan, owned, chosen)) continue;

                var context = owned.Concat(chosen.Values).ToList();
                var profile = CompatibilityProfile.From(context);

                var spent = chosen.Values.Sum(c => c.Price);
                var remaining = budget - spent;
                var mult = multiplier.TryGetValue(step, out var m) ? m : 1m;
                var target = budget * plan.Allocation[step] * mult;

                // Reserva: lo minimo que van a costar los pasos que todavia faltan.
                var reserve = steps.Skip(i + 1)
                    .Where(s => IsEligible(s, plan, owned, chosen))
                    .Sum(s => MinPrice(catalog, s, profile));

                var pool = catalog
                    .Where(p => p.ComponentType == step)
                    .Where(p => chosen.Values.All(c => c.ProductId != p.ProductId))
                    .Where(profile.Satisfies)
                    .Where(p => IsAcceptableCpu(p, plan, owned, step))
                    .ToList();

                var pick = pool.Count == 0 ? null : Pick(pool, target, remaining, reserve, preferredBrand);
                if (pick is null) { failed = step; break; }

                chosen[step] = pick;
                reasons[step] = profile.Explain(pick);
            }

            if (failed is null) break;
            if (iter == MaxRepairIterations) break;

            // Reparacion: bajar de gama al que mas se paso de su franja libera presupuesto.
            // Se prefiere uno que todavia no se haya tocado: repetir el mismo no libera nada
            // cuando su precio esta atado a una restriccion dura (ej. watts minimos de fuente).
            var overspender = PickOverspender(catalog, owned, chosen, plan, budget, repaired);
            if (overspender is null) break;

            repaired.Add(overspender.Value);
            multiplier[overspender.Value] = (multiplier.TryGetValue(overspender.Value, out var prev) ? prev : 1m) * RepairFactor;
            notes.Add($"Baje de gama {SpecMapper.Label(overspender.Value)} para que entrara {SpecMapper.Label(failed.Value)}");
        }

        if (failed is not null)
            notes.Add($"No encontre {SpecMapper.Label(failed.Value)} compatible dentro del presupuesto");

        return new BuildPlanResult(chosen, reasons, notes, failed, iterations);
    }

    internal static ComponentType? PickOverspender(
        IReadOnlyList<ComponentSnapshot> catalog,
        IReadOnlyList<ComponentSnapshot> owned,
        IReadOnlyDictionary<ComponentType, ComponentSnapshot> chosen,
        BudgetProfile plan,
        decimal budget,
        IReadOnlySet<ComponentType> repaired)
    {
        var all = chosen
            .Where(kv => plan.Allocation.TryGetValue(kv.Key, out var s) && s > 0)
            .OrderByDescending(kv => kv.Value.Price / (budget * plan.Allocation[kv.Key]))
            .Select(kv => kv.Key)
            .ToList();

        // Bajar de gama a uno que ya esta en su piso (el cooler mas barato, la GPU mas barata, la
        // fuente minima para esos watts) no libera nada y gasta una iteracion. Con $700 en "edicion"
        // se gastaban las 3 asi y el gabinete quedaba afuera aunque habia build valida.
        var ranked = all.Where(t => CanDowngrade(catalog, owned, chosen, t)).ToList();
        if (ranked.Count == 0) ranked = all;

        // Ojo: FirstOrDefault sobre List<ComponentType> devuelve default(ComponentType) == Cpu cuando
        // ya se rebajaron todos, y "is { }" siempre matchea un enum. Asi se terminaba bajando el CPU
        // en vez del que mas se pasaba (A8). Con el cast a nullable, "ninguno" es null de verdad.
        var fresh = ranked.Where(t => !repaired.Contains(t)).Cast<ComponentType?>().FirstOrDefault();
        return fresh ?? (ranked.Count > 0 ? ranked[0] : null);
    }

    /// <summary>Hay un reemplazo mas barato del mismo tipo compatible con el resto de lo elegido.</summary>
    private static bool CanDowngrade(
        IReadOnlyList<ComponentSnapshot> catalog,
        IReadOnlyList<ComponentSnapshot> owned,
        IReadOnlyDictionary<ComponentType, ComponentSnapshot> chosen,
        ComponentType type)
    {
        var current = chosen[type];
        var rest = CompatibilityProfile.From(owned.Concat(chosen.Where(kv => kv.Key != type).Select(kv => kv.Value)));
        return catalog.Any(p => p.ComponentType == type && p.Price < current.Price && rest.Satisfies(p));
    }

    /// <summary>Orden de decision con el ancla al frente.</summary>
    internal static List<ComponentType> OrderedSteps(BudgetProfile plan)
    {
        var order = new List<ComponentType> { plan.Anchor };
        order.AddRange(CanonicalOrder.Where(t => t != plan.Anchor));
        return order;
    }

    /// <summary>Un paso se ejecuta si no lo aporta el usuario, tiene franja y hace falta.</summary>
    internal static bool IsEligible(
        ComponentType step,
        BudgetProfile plan,
        IReadOnlyList<ComponentSnapshot> owned,
        IReadOnlyDictionary<ComponentType, ComponentSnapshot> chosen)
    {
        if (owned.Any(o => o.ComponentType == step)) return false;
        if (!plan.Allocation.TryGetValue(step, out var share) || share <= 0) return false;

        var cpu = chosen.TryGetValue(ComponentType.Cpu, out var c)
            ? c
            : owned.FirstOrDefault(o => o.ComponentType == ComponentType.Cpu);

        // El cooler solo se compra si el CPU elegido lo pide (R15).
        if (step == ComponentType.Cooler && cpu?.RequiresCooler != true) return false;

        // La GPU solo si el CPU no tiene graficos integrados (R14), salvo que sea el ancla.
        if (step == ComponentType.Gpu && step != plan.Anchor && cpu?.HasIntegratedGraphics == true) return false;

        return true;
    }

    /// <summary>
    /// Si el plan no compra GPU (oficina) y el usuario tampoco tiene una, el CPU DEBE traer
    /// graficos integrados: si no, la maquina arranca sin imagen (R14).
    /// </summary>
    private static bool IsAcceptableCpu(
        ComponentSnapshot candidate, BudgetProfile plan, IReadOnlyList<ComponentSnapshot> owned, ComponentType step)
    {
        if (step != ComponentType.Cpu) return true;

        var buysGpu = plan.Allocation.TryGetValue(ComponentType.Gpu, out var g) && g > 0;
        var hasGpu = owned.Any(o => o.ComponentType == ComponentType.Gpu);
        if (buysGpu || hasGpu) return true;

        return candidate.HasIntegratedGraphics == true;
    }

    /// <summary>Piso de precio de un tipo: lo mas barato compatible, o lo mas barato a secas.</summary>
    internal static decimal MinPrice(
        IReadOnlyList<ComponentSnapshot> catalog, ComponentType type, CompatibilityProfile profile)
    {
        var ofType = catalog.Where(p => p.ComponentType == type).ToList();
        if (ofType.Count == 0) return 0m;

        var compatible = ofType.Where(profile.Satisfies).ToList();
        return (compatible.Count > 0 ? compatible : ofType).Min(p => p.Price);
    }

    /// <summary>
    /// Dentro de la franja se elige lo mas caro que entra (mejor producto por esa plata),
    /// siempre dejando la reserva para lo que falta. Si nada entra, se relaja en cascada:
    /// primero el techo de franja, despues la reserva. Relajar la reserva puede dejar la
    /// build incompleta, pero es preferible a no devolver nada.
    /// </summary>
    private static ComponentSnapshot? Pick(
        IReadOnlyList<ComponentSnapshot> pool, decimal target, decimal remaining, decimal reserve, string? preferredBrand)
    {
        var preferred = string.IsNullOrWhiteSpace(preferredBrand)
            ? pool
            : pool.Where(p => p.Brand.Contains(preferredBrand, StringComparison.OrdinalIgnoreCase)).ToList();
        if (preferred.Count == 0) preferred = pool;

        var affordable = remaining - reserve;

        var inBand = preferred.Where(p => p.Price <= Math.Min(target * BandTolerance, affordable))
            .OrderByDescending(p => p.Price).FirstOrDefault();
        if (inBand is not null) return inBand;

        var withReserve = preferred.Where(p => p.Price <= affordable).OrderBy(p => p.Price).FirstOrDefault();
        if (withReserve is not null) return withReserve;

        var withoutReserve = preferred.Where(p => p.Price <= remaining).OrderBy(p => p.Price).FirstOrDefault();
        if (withoutReserve is not null) return withoutReserve;

        // Ultimo intento ignorando la preferencia de marca.
        return pool.Where(p => p.Price <= remaining).OrderBy(p => p.Price).FirstOrDefault();
    }
}
