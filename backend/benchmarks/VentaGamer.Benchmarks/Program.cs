using System.Diagnostics;
using System.Globalization;
using BenchmarkDotNet.Running;
using VentaGamer.Benchmarks;
using VentaGamer.Infrastructure.Compatibility;

// "amdahl": medicion rapida (mediana de N corridas con Stopwatch) para la tabla de
// docs/rendimiento-paralelo.md. Para numeros rigurosos usar BenchmarkDotNet (sin argumentos).
if (args.Length > 0 && args[0] == "amdahl")
{
    var copies = args.Length > 1 ? int.Parse(args[1], CultureInfo.InvariantCulture) : 3;
    var runs = args.Length > 2 ? int.Parse(args[2], CultureInfo.InvariantCulture) : 7;
    var catalog = copies == 1 ? Catalogs.Real : Catalogs.Scaled(copies);
    var plan = BudgetProfiles.Resolve("gaming1440");
    Console.WriteLine($"Catalogo: {catalog.Count} componentes, presupuesto 1800, gaming1440, {runs} corridas, {Environment.ProcessorCount} nucleos logicos");
    Console.WriteLine("workers | mediana ms | speedup | eficiencia | Karp-Flatt (fraccion serial) | nodos");

    // Calentamiento (JIT) antes de medir.
    BuildOptimizer.Optimize(catalog, [], 1800m, plan, 3, 1);

    double? t1 = null;
    foreach (var p in new[] { 1, 2, 4, 6, 8, Environment.ProcessorCount }.Distinct().Where(p => p <= Environment.ProcessorCount))
    {
        var times = new List<double>();
        long nodes = 0;
        for (var r = 0; r < runs; r++)
        {
            var sw = Stopwatch.StartNew();
            var res = BuildOptimizer.Optimize(catalog, [], 1800m, plan, 3, p);
            sw.Stop();
            times.Add(sw.Elapsed.TotalMilliseconds);
            nodes = res.Stats.NodesExplored;
        }
        times.Sort();
        var median = times[times.Count / 2];
        t1 ??= median;
        var speedup = t1.Value / median;
        var efficiency = speedup / p;
        var karpFlatt = p == 1 ? double.NaN : (1 / speedup - 1d / p) / (1 - 1d / p);
        Console.WriteLine(string.Create(CultureInfo.InvariantCulture,
            $"{p,7} | {median,10:F1} | {speedup,7:F2} | {efficiency,10:P0} | {(double.IsNaN(karpFlatt) ? "-" : karpFlatt.ToString("F3", CultureInfo.InvariantCulture)),28} | {nodes}"));
    }
    return;
}

// "load <baseUrl> <segundos> <concurrencia>": prueba de carga simple contra la API (mismo
// escenario que tools/load/k6-catalogo.js, para quien no tenga k6).
if (args.Length > 0 && args[0] == "load")
{
    var baseUrl = args.Length > 1 ? args[1].TrimEnd('/') : "http://localhost:5050";
    var seconds = args.Length > 2 ? int.Parse(args[2], CultureInfo.InvariantCulture) : 20;
    var concurrency = args.Length > 3 ? int.Parse(args[3], CultureInfo.InvariantCulture) : 20;
    await LoadTest.RunAsync(baseUrl, TimeSpan.FromSeconds(seconds), concurrency);
    return;
}

BenchmarkSwitcher.FromAssembly(typeof(OptimizerBenchmarks).Assembly).Run(args);
