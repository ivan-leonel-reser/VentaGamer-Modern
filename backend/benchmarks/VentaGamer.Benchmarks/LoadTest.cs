using System.Collections.Concurrent;
using System.Diagnostics;
using System.Globalization;
using System.Net;

namespace VentaGamer.Benchmarks;

/// <summary>
/// Prueba de carga de lectura del catalogo: N usuarios virtuales en bucle cerrado durante T
/// segundos, mezclando listado, busqueda, detalle y GET condicional (If-None-Match -> 304).
/// Informa RPS, latencias p50/p95/p99 y errores. El rate limiter global de la API (60/min por IP)
/// hay que relajarlo para medir: levantar la API con RateLimit__GlobalPermitPerMinute=1000000.
/// </summary>
public static class LoadTest
{
    private static readonly string[] Searches = ["ryzen", "rtx", "ddr5", "fuente", "gabinete", "ssd"];

    public static async Task RunAsync(string baseUrl, TimeSpan duration, int concurrency)
    {
        using var http = new HttpClient(new SocketsHttpHandler { MaxConnectionsPerServer = concurrency * 2 })
        {
            BaseAddress = new Uri(baseUrl),
            Timeout = TimeSpan.FromSeconds(10),
        };

        // ETag del primer producto para el escenario condicional.
        using var first = await http.GetAsync(new Uri("/api/products/21", UriKind.Relative));
        var etag = first.Headers.ETag?.ToString();

        var latencies = new ConcurrentBag<double>();
        var status = new ConcurrentDictionary<int, int>();
        long errors = 0;
        using var cts = new CancellationTokenSource(duration);
        var sw = Stopwatch.StartNew();

        var users = Enumerable.Range(0, concurrency).Select(async u =>
        {
            var rnd = new Random(u);
            while (!cts.IsCancellationRequested)
            {
                var roll = rnd.Next(100);
                using var req = new HttpRequestMessage(HttpMethod.Get, roll switch
                {
                    < 40 => $"/api/products?page={rnd.Next(1, 5)}&pageSize=12",
                    < 70 => $"/api/products?search={Searches[rnd.Next(Searches.Length)]}",
                    < 90 => $"/api/products/{rnd.Next(1, 106)}",
                    _ => "/api/products/21",
                });
                if (roll >= 90 && etag is not null) req.Headers.TryAddWithoutValidation("If-None-Match", etag);

                var t = Stopwatch.GetTimestamp();
                try
                {
                    using var res = await http.SendAsync(req, HttpCompletionOption.ResponseContentRead, CancellationToken.None);
                    latencies.Add(Stopwatch.GetElapsedTime(t).TotalMilliseconds);
                    status.AddOrUpdate((int)res.StatusCode, 1, (_, n) => n + 1);
                    if ((int)res.StatusCode >= 500 || res.StatusCode == HttpStatusCode.TooManyRequests) Interlocked.Increment(ref errors);
                }
                catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
                {
                    Interlocked.Increment(ref errors);
                }
            }
        }).ToArray();
        await Task.WhenAll(users);
        sw.Stop();

        var sorted = latencies.OrderBy(x => x).ToArray();
        double P(double q) => sorted.Length == 0 ? 0 : sorted[Math.Min(sorted.Length - 1, (int)(q * sorted.Length))];
        var inv = CultureInfo.InvariantCulture;
        Console.WriteLine(string.Create(inv, $"{concurrency} usuarios virtuales, {sw.Elapsed.TotalSeconds:F1} s contra {baseUrl}"));
        Console.WriteLine(string.Create(inv, $"requests: {sorted.Length}  RPS: {sorted.Length / sw.Elapsed.TotalSeconds:F0}  errores (5xx/429/red): {errors}"));
        Console.WriteLine(string.Create(inv, $"latencia ms  p50: {P(0.50):F1}  p95: {P(0.95):F1}  p99: {P(0.99):F1}  max: {(sorted.Length == 0 ? 0 : sorted[^1]):F1}"));
        Console.WriteLine("status: " + string.Join(", ", status.OrderBy(kv => kv.Key).Select(kv => $"{kv.Key}={kv.Value}")));
    }
}
