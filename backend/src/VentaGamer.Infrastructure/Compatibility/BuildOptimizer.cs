using System.Diagnostics;
using VentaGamer.Application.Compatibility;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Infrastructure.Compatibility;

public sealed record OptimizedBuild(IReadOnlyList<ComponentSnapshot> Chosen, decimal Cost, double Score);

public sealed record OptimizerStats(
    long NodesExplored, long Pruned, int Workers, int WorkItems, TimeSpan Elapsed, TimeSpan SequentialPart, bool Exhaustive);

public sealed record OptimizerResult(IReadOnlyList<OptimizedBuild> Top, OptimizerStats Stats);

/// <summary>
/// Optimizador EXACTO de armados (U7, programacion paralela). El greedy de <see cref="BuildPlanner"/>
/// decide componente por componente y nunca vuelve atras; este recorre el arbol de combinaciones
/// compatibles con branch and bound y devuelve las <c>top</c> mejores.
///
/// <para><b>Objetivo</b>: maximizar Σ share_t · ln(precio_t) con Σ precio ≤ presupuesto. Con utilidad
/// logaritmica el optimo continuo reparte la plata exactamente en proporcion a <c>share_t</c> (el
/// reparto del caso de uso), asi que el optimizador persigue lo mismo que el greedy pero sin sus
/// decisiones miopes. El cooler no suma utilidad: es costo que habilita al CPU.</para>
///
/// <para><b>Poda</b>: (1) costo parcial + piso de lo que falta &gt; presupuesto; (2) utilidad parcial +
/// cota optimista de lo que falta &lt; la k-esima mejor encontrada.</para>
///
/// <para><b>Paralelismo</b>: los dos primeros niveles del arbol (ancla x segundo componente) se
/// reparten como unidades de trabajo independientes en <see cref="Parallel.ForEach{TSource}(IEnumerable{TSource}, ParallelOptions, Action{TSource})"/>.
/// Comparten solo el top-k (con lock) y su umbral (lectura sin lock): cuando un worker encuentra
/// una buena solucion, los demas podan mas. La parte secuencial (preparar candidatos y armar las
/// unidades) se mide aparte para la ley de Amdahl (docs/rendimiento-paralelo.md).</para>
/// </summary>
public static class BuildOptimizer
{
    public const long DefaultNodeBudget = 3_000_000;

    private static readonly ComponentType[] CanonicalOrder =
    {
        ComponentType.Cpu, ComponentType.Motherboard, ComponentType.Ram, ComponentType.Gpu,
        ComponentType.Cooler, ComponentType.Storage, ComponentType.PowerSupply, ComponentType.Case,
    };

    public static OptimizerResult Optimize(
        IReadOnlyList<ComponentSnapshot> catalog,
        IReadOnlyList<ComponentSnapshot> owned,
        decimal budget,
        BudgetProfile plan,
        int top = 3,
        int maxDegreeOfParallelism = -1,
        long nodeBudget = DefaultNodeBudget,
        CancellationToken ct = default)
    {
        var total = Stopwatch.StartNew();
        top = Math.Clamp(top, 1, 5);
        var workers = maxDegreeOfParallelism <= 0 ? Environment.ProcessorCount : maxDegreeOfParallelism;

        var steps = new List<ComponentType> { plan.Anchor };
        steps.AddRange(CanonicalOrder.Where(t => t != plan.Anchor));
        steps.RemoveAll(t => owned.Any(o => o.ComponentType == t)
                             || !plan.Allocation.TryGetValue(t, out var share) || share <= 0);

        // Candidatos por tipo, del mas caro al mas barato: las buenas soluciones aparecen primero
        // y el umbral sube rapido (poda mas).
        var byType = steps.ToDictionary(t => t, t => catalog
            .Where(p => p.ComponentType == t && p.Price > 0)
            .OrderByDescending(p => p.Price).ThenBy(p => p.ProductId)
            .ToArray());
        var minPrice = byType.ToDictionary(kv => kv.Key, kv => kv.Value.Length == 0 ? 0m : kv.Value.Min(p => p.Price));

        var search = new Search(plan, owned, budget, steps, byType, minPrice, new TopK(top), nodeBudget, ct);

        // Unidades de trabajo: prefijos de 2 niveles validos.
        var units = search.Prefixes(depth: Math.Min(2, steps.Count)).ToList();
        var sequential = total.Elapsed;

        var options = new ParallelOptions { MaxDegreeOfParallelism = workers, CancellationToken = ct };
        Parallel.ForEach(units, options, unit => search.Run(unit));

        total.Stop();
        var stats = new OptimizerStats(search.Nodes, search.Pruned, workers, units.Count, total.Elapsed, sequential, !search.Truncated);
        return new OptimizerResult(search.TopK.Snapshot(), stats);
    }

    /// <summary>Utilidad de una solucion completa (la misma funcion que optimiza la busqueda).</summary>
    public static double Score(BudgetProfile plan, IEnumerable<ComponentSnapshot> chosen)
        => chosen.Where(c => c.ComponentType != ComponentType.Cooler)
            .Sum(c => (double)plan.Allocation.GetValueOrDefault(c.ComponentType) * Math.Log((double)Math.Max(c.Price, 1m)));

    private sealed class Search
    {
        private readonly BudgetProfile _plan;
        private readonly IReadOnlyList<ComponentSnapshot> _owned;
        private readonly decimal _budget;
        private readonly List<ComponentType> _steps;
        private readonly Dictionary<ComponentType, ComponentSnapshot[]> _byType;
        private readonly Dictionary<ComponentType, decimal> _minPrice;
        private readonly long _nodeBudget;
        private readonly CancellationToken _ct;
        private readonly bool _buysOrHasGpu;

        private long _nodes;
        private long _pruned;
        private volatile bool _truncated;

        public Search(BudgetProfile plan, IReadOnlyList<ComponentSnapshot> owned, decimal budget, List<ComponentType> steps,
            Dictionary<ComponentType, ComponentSnapshot[]> byType, Dictionary<ComponentType, decimal> minPrice, TopK topK,
            long nodeBudget, CancellationToken ct)
        {
            _plan = plan;
            _owned = owned;
            _budget = budget;
            _steps = steps;
            _byType = byType;
            _minPrice = minPrice;
            TopK = topK;
            _nodeBudget = nodeBudget;
            _ct = ct;
            _buysOrHasGpu = (plan.Allocation.TryGetValue(ComponentType.Gpu, out var g) && g > 0)
                            || owned.Any(o => o.ComponentType == ComponentType.Gpu);
        }

        public TopK TopK { get; }
        public long Nodes => Interlocked.Read(ref _nodes);
        public long Pruned => Interlocked.Read(ref _pruned);
        public bool Truncated => _truncated;

        /// <summary>Prefijos validos de <paramref name="depth"/> niveles (con los pasos que se saltean).</summary>
        public IEnumerable<ComponentSnapshot[]> Prefixes(int depth)
        {
            var acc = new List<ComponentSnapshot[]> { Array.Empty<ComponentSnapshot>() };
            for (var level = 0; level < depth; level++)
            {
                var next = new List<ComponentSnapshot[]>();
                foreach (var prefix in acc)
                {
                    var (step, _) = NextStep(prefix, level);
                    if (step is null) { next.Add(prefix); continue; }
                    foreach (var c in Candidates(step.Value, prefix, prefix.Sum(p => p.Price)))
                        next.Add([.. prefix, c]);
                }
                acc = next;
            }
            return acc;
        }

        public void Run(ComponentSnapshot[] prefix)
        {
            long nodes = 0, pruned = 0;
            var chosen = new List<ComponentSnapshot>(prefix);
            var level = prefix.Length == 0 ? 0 : _steps.IndexOf(prefix[^1].ComponentType) + 1;
            Dfs(chosen, level, chosen.Sum(c => c.Price), Score(_plan, chosen), ref nodes, ref pruned);
            Interlocked.Add(ref _nodes, nodes);
            Interlocked.Add(ref _pruned, pruned);
        }

        private void Dfs(List<ComponentSnapshot> chosen, int level, decimal cost, double score, ref long nodes, ref long pruned)
        {
            if (_truncated) return;
            if (++nodes % 4096 == 0)
            {
                _ct.ThrowIfCancellationRequested();
                if (Interlocked.Add(ref _nodes, 4096) > _nodeBudget) { _truncated = true; return; }
                nodes -= 4096;
            }

            var (step, nextLevel) = NextStep(chosen, level);
            if (step is null)
            {
                TopK.Offer(new OptimizedBuild(chosen.ToArray(), cost, score));
                return;
            }

            // Cotas de lo que falta despues de este paso.
            var floorAfter = FloorAfter(chosen, nextLevel);
            var boundAfter = BoundAfter(chosen, nextLevel, _budget - cost);

            foreach (var c in Candidates(step.Value, chosen, cost))
            {
                var newCost = cost + c.Price;
                if (newCost + floorAfter > _budget) { pruned++; continue; }

                var gain = step == ComponentType.Cooler ? 0d
                    : (double)_plan.Allocation[step.Value] * Math.Log((double)Math.Max(c.Price, 1m));
                if (score + gain + boundAfter < TopK.Threshold) { pruned++; continue; }

                chosen.Add(c);
                Dfs(chosen, nextLevel, newCost, score + gain, ref nodes, ref pruned);
                chosen.RemoveAt(chosen.Count - 1);
                if (_truncated) return;
            }
        }

        /// <summary>Siguiente paso a decidir desde <paramref name="level"/>, salteando los no elegibles.</summary>
        private (ComponentType? Step, int NextLevel) NextStep(IReadOnlyList<ComponentSnapshot> chosen, int level)
        {
            for (var i = level; i < _steps.Count; i++)
                if (IsEligible(_steps[i], chosen)) return (_steps[i], i + 1);
            return (null, _steps.Count);
        }

        /// <summary>Misma elegibilidad que el greedy (R14/R15), para que los dos sean comparables.</summary>
        private bool IsEligible(ComponentType step, IReadOnlyList<ComponentSnapshot> chosen)
        {
            var cpu = chosen.FirstOrDefault(c => c.ComponentType == ComponentType.Cpu)
                      ?? _owned.FirstOrDefault(o => o.ComponentType == ComponentType.Cpu);
            if (step == ComponentType.Cooler && cpu?.RequiresCooler != true) return false;
            if (step == ComponentType.Gpu && step != _plan.Anchor && cpu?.HasIntegratedGraphics == true) return false;
            return true;
        }

        private IEnumerable<ComponentSnapshot> Candidates(ComponentType step, IReadOnlyList<ComponentSnapshot> chosen, decimal cost)
        {
            var profile = CompatibilityProfile.From(_owned.Concat(chosen).ToList());
            var remaining = _budget - cost;
            foreach (var c in _byType[step])
            {
                if (c.Price > remaining) continue;
                if (step == ComponentType.Cpu && !_buysOrHasGpu && c.HasIntegratedGraphics != true) continue;
                if (!profile.Satisfies(c)) continue;
                yield return c;
            }
        }

        /// <summary>Piso de costo de los pasos que faltan (ignorando compatibilidad: es optimista).</summary>
        private decimal FloorAfter(IReadOnlyList<ComponentSnapshot> chosen, int fromLevel)
        {
            decimal sum = 0;
            for (var i = fromLevel; i < _steps.Count; i++)
            {
                var t = _steps[i];
                // Cooler/GPU con elegibilidad incierta (CPU sin decidir) no suman al piso: cota valida.
                if (t is ComponentType.Cooler or ComponentType.Gpu && !IsEligible(t, chosen)) continue;
                if (t is ComponentType.Cooler && !chosen.Any(c => c.ComponentType == ComponentType.Cpu)) continue;
                sum += _minPrice[t];
            }
            return sum;
        }

        /// <summary>Cota superior de utilidad de lo que falta: el mas caro que entra en la plata que queda.</summary>
        private double BoundAfter(IReadOnlyList<ComponentSnapshot> chosen, int fromLevel, decimal remaining)
        {
            double sum = 0;
            for (var i = fromLevel; i < _steps.Count; i++)
            {
                var t = _steps[i];
                if (t == ComponentType.Cooler) continue;
                var best = _byType[t].FirstOrDefault(p => p.Price <= remaining);
                if (best is null) continue;
                sum += (double)_plan.Allocation[t] * Math.Log((double)Math.Max(best.Price, 1m));
            }
            return sum;
        }
    }

    /// <summary>
    /// Las k mejores soluciones, distintas entre si en al menos 2 componentes (si no, las 3
    /// "opciones" podian diferir solo en el gabinete). Umbral = la k-esima: con menos de k es -inf.
    /// </summary>
    internal sealed class TopK
    {
        private readonly int _k;
        private readonly List<OptimizedBuild> _items = new();
        private readonly Lock _lock = new();
        private double _threshold = double.NegativeInfinity;

        public TopK(int k) => _k = k;

        public double Threshold => Volatile.Read(ref _threshold);

        public void Offer(OptimizedBuild candidate)
        {
            if (candidate.Score < Threshold) return;
            lock (_lock)
            {
                var similar = _items.FindIndex(x => Differences(x, candidate) < 2);
                if (similar >= 0)
                {
                    if (Compare(candidate, _items[similar]) <= 0) return;
                    _items.RemoveAt(similar);
                }
                _items.Add(candidate);
                _items.Sort((a, b) => Compare(b, a));
                if (_items.Count > _k) _items.RemoveRange(_k, _items.Count - _k);
                if (_items.Count == _k) Volatile.Write(ref _threshold, _items[^1].Score);
            }
        }

        public IReadOnlyList<OptimizedBuild> Snapshot()
        {
            lock (_lock) return _items.ToList();
        }

        /// <summary>Mayor utilidad gana; empate: menor costo; empate: ids menores (determinista en paralelo).</summary>
        private static int Compare(OptimizedBuild a, OptimizedBuild b)
        {
            var byScore = a.Score.CompareTo(b.Score);
            if (Math.Abs(a.Score - b.Score) > 1e-9) return byScore;
            var byCost = b.Cost.CompareTo(a.Cost);
            if (byCost != 0) return byCost;
            return string.CompareOrdinal(Key(b), Key(a));
        }

        private static string Key(OptimizedBuild b) => string.Join(',', b.Chosen.Select(c => c.ProductId).Order());

        private static int Differences(OptimizedBuild a, OptimizedBuild b)
            => a.Chosen.Select(c => c.ProductId).Except(b.Chosen.Select(c => c.ProductId)).Count();
    }
}
