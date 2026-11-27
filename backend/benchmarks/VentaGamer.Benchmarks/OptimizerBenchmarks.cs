using BenchmarkDotNet.Attributes;
using VentaGamer.Application.Compatibility;
using VentaGamer.Infrastructure.Compatibility;

namespace VentaGamer.Benchmarks;

/// <summary>
/// Greedy vs optimizador exacto, y el optimizador con 1..N workers (speedup para Amdahl).
/// Correr: dotnet run -c Release --project benchmarks/VentaGamer.Benchmarks -- --filter '*'
/// </summary>
[MemoryDiagnoser]
public class OptimizerBenchmarks
{
    private IReadOnlyList<ComponentSnapshot> _catalog = [];
    private readonly BudgetProfile _plan = BudgetProfiles.Resolve("gaming1440");

    [Params(1, 3)]
    public int Copies { get; set; }

    [Params(1, 2, 4, 8)]
    public int Workers { get; set; }

    [GlobalSetup]
    public void Setup() => _catalog = Copies == 1 ? Catalogs.Real : Catalogs.Scaled(Copies);

    [Benchmark(Description = "Greedy (BuildPlanner)")]
    public BuildPlanResult Greedy() => BuildPlanner.Plan(_catalog, [], 1800m, _plan);

    [Benchmark(Description = "Branch and bound top-3")]
    public OptimizerResult Exact() => BuildOptimizer.Optimize(_catalog, [], 1800m, _plan, top: 3, maxDegreeOfParallelism: Workers);
}
