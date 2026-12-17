// Cliente de ejemplo de la integracion B2B (unidad 3).
//
//   dotnet run --project tools/VentaGamer.B2BClient -- [comando] [opciones]
//
// Comandos:
//   grpc                 Check + GetCandidates contra el servicio gRPC (default)
//   watch [segundos]     WatchStock: imprime cada cambio de stock que llega por el stream
//   soap                 Login como partner + POST SOAP (ObtenerCatalogo y CotizarArmado)
//
// Opciones (variables de entorno):
//   VG_GRPC_URL   default http://localhost:5051  (h2c, HTTP/2 sin TLS)
//   VG_API_URL    default http://localhost:5050
//   VG_USER / VG_PASSWORD  default partner / Partner123! (usuario demo de Development)

using System.Globalization;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using Grpc.Core;
using Grpc.Net.Client;
using VentaGamer.Api.Integration.Grpc.V1;

var command = args.Length > 0 ? args[0] : "grpc";
var grpcUrl = Environment.GetEnvironmentVariable("VG_GRPC_URL") ?? "http://localhost:5051";
var apiUrl = (Environment.GetEnvironmentVariable("VG_API_URL") ?? "http://localhost:5050").TrimEnd('/');

try
{
    switch (command)
    {
        case "grpc":
            await RunGrpcAsync(grpcUrl);
            break;
        case "watch":
            var seconds = args.Length > 1 ? int.Parse(args[1], CultureInfo.InvariantCulture) : 60;
            await RunWatchAsync(grpcUrl, seconds);
            break;
        case "soap":
            await RunSoapAsync(apiUrl);
            break;
        default:
            Console.Error.WriteLine($"Comando desconocido: {command} (grpc | watch | soap)");
            return 2;
    }
    return 0;
}
catch (RpcException ex)
{
    Console.Error.WriteLine($"gRPC fallo: {ex.StatusCode} - {ex.Status.Detail}");
    return 1;
}
catch (HttpRequestException ex)
{
    Console.Error.WriteLine($"HTTP fallo: {ex.Message}");
    return 1;
}

static async Task RunGrpcAsync(string url)
{
    using var channel = GrpcChannel.ForAddress(url);
    var client = new Compatibility.CompatibilityClient(channel);

    // Ryzen 5 5600 (AM4/DDR4) + placa AM5 + 2 x RAM DDR5: tiene que dar incompatible.
    var check = new CheckRequest();
    check.ProductIds.AddRange([21, 35, 49, 49]);
    var reply = await client.CheckAsync(check);

    Console.WriteLine($"== Check [{string.Join(", ", check.ProductIds)}]");
    Console.WriteLine($"compatible={reply.IsCompatible} total={reply.Total} consumo={reply.EstimatedWatts}W psu>={reply.RecommendedPsuWatts}W");
    Console.WriteLine($"resumen: {reply.Summary}");
    foreach (var v in reply.Violations)
        Console.WriteLine($"  [{v.Code}] {v.Message}");
    Console.WriteLine($"faltan: {string.Join(", ", reply.MissingTypes)}");
    Console.WriteLine($"tamanio del mensaje protobuf: {reply.CalculateSize()} bytes");

    // Placas compatibles con el Ryzen 5 5600 (contexto acumulativo: socket AM4 + DDR4).
    var candidatesReq = new CandidatesRequest { ComponentType = "Motherboard", Take = 5 };
    candidatesReq.ContextProductIds.Add(21);
    var candidates = await client.GetCandidatesAsync(candidatesReq);

    Console.WriteLine();
    Console.WriteLine("== GetCandidates Motherboard para [21]");
    foreach (var c in candidates.Candidates)
        Console.WriteLine($"  {c.ProductId,4}  {c.Title,-40} ${c.Price,9}  stock={c.Stock}  {c.Reason}");
}

static async Task RunWatchAsync(string url, int seconds)
{
    using var channel = GrpcChannel.ForAddress(url);
    var client = new Compatibility.CompatibilityClient(channel);
    using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(seconds));

    Console.WriteLine($"== WatchStock ({seconds}s). Hace un checkout o cancela un pedido para ver cambios...");
    using var call = client.WatchStock(new WatchStockRequest(), cancellationToken: cts.Token);
    try
    {
        await foreach (var level in call.ResponseStream.ReadAllAsync(cts.Token))
            Console.WriteLine($"  {level.ChangedAt.ToDateTime():HH:mm:ss}Z producto {level.ProductId} -> stock {level.Stock}");
    }
    catch (RpcException ex) when (ex.StatusCode == StatusCode.Cancelled)
    {
        Console.WriteLine("(fin del tiempo de escucha)");
    }
}

static async Task RunSoapAsync(string apiUrl)
{
    using var http = new HttpClient { BaseAddress = new Uri(apiUrl) };

    var user = Environment.GetEnvironmentVariable("VG_USER") ?? "partner";
    var password = Environment.GetEnvironmentVariable("VG_PASSWORD") ?? "Partner123!";
    using var login = await http.PostAsJsonAsync("/api/v1/auth/login", new { username = user, password });
    login.EnsureSuccessStatusCode();
    var token = (await login.Content.ReadFromJsonAsync<LoginReply>())?.AccessToken
                ?? throw new InvalidOperationException("El login no devolvio token");
    http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);

    await PostSoapAsync(http, "ObtenerCatalogo", """
        <b2b:ObtenerCatalogo>
          <b2b:pagina>1</b2b:pagina>
          <b2b:tamanio>3</b2b:tamanio>
          <b2b:categoria>Procesadores</b2b:categoria>
        </b2b:ObtenerCatalogo>
        """);

    await PostSoapAsync(http, "CotizarArmado", """
        <b2b:CotizarArmado>
          <b2b:productIds>
            <arr:int>21</arr:int>
            <arr:int>32</arr:int>
            <arr:int>44</arr:int>
          </b2b:productIds>
        </b2b:CotizarArmado>
        """);
}

static async Task PostSoapAsync(HttpClient http, string action, string body)
{
    var envelope = $"""
        <soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"
                       xmlns:b2b="urn:ventagamer:b2b:v1"
                       xmlns:arr="http://schemas.microsoft.com/2003/10/Serialization/Arrays">
          <soap:Body>
        {body}
          </soap:Body>
        </soap:Envelope>
        """;

    using var request = new HttpRequestMessage(HttpMethod.Post, "/soap/b2b")
    {
        Content = new StringContent(envelope, Encoding.UTF8, "text/xml"),
    };
    request.Headers.Add("SOAPAction", $"\"urn:ventagamer:b2b:v1/CatalogoB2B/{action}\"");

    using var response = await http.SendAsync(request);
    Console.WriteLine($"== SOAP {action} -> HTTP {(int)response.StatusCode}");
    Console.WriteLine(await response.Content.ReadAsStringAsync());
    Console.WriteLine();
}

internal sealed record LoginReply(string AccessToken);
