using System.Globalization;
using System.Net;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Server.Kestrel.Core;
using SoapCore;
using VentaGamer.Api.Hubs;
using VentaGamer.Api.Integration.Grpc;
using VentaGamer.Api.Integration.Soap;
using VentaGamer.Application.Notifications;

namespace VentaGamer.Api.Integration;

/// <summary>
/// Integracion entre sistemas (unidad 3): SOAP B2B en <c>/soap/b2b</c> y gRPC en un puerto h2c
/// dedicado (<c>Grpc:Port</c>). Todo el cableado vive aca para no ensuciar Program.cs.
/// </summary>
public static class IntegrationSetup
{
    public const string B2BPolicy = "b2b.access";

    public static WebApplicationBuilder AddB2BIntegration(this WebApplicationBuilder builder)
    {
        ConfigureGrpcPort(builder);

        // Stock en vivo: SignalR (navegador) + StockFeed (stream gRPC) con un solo notificador.
        builder.Services.AddSingleton<StockFeed>();
        builder.Services.AddSingleton<SignalRRealtimeNotifier>();
        builder.Services.AddSingleton<IRealtimeNotifier>(sp => new StockFeedRealtimeNotifier(
            sp.GetRequiredService<SignalRRealtimeNotifier>(), sp.GetRequiredService<StockFeed>()));

        builder.Services.AddGrpc(o =>
        {
            o.EnableDetailedErrors = false; // nunca mandar ex.Message al cliente
            o.MaxReceiveMessageSize = 64 * 1024;
        });

        builder.Services.AddHttpContextAccessor();
        builder.Services.AddSoapCore();
        builder.Services.AddSoapExceptionTransformer(CatalogoB2BService.SafeFaultMessage);
        builder.Services.AddScoped<ICatalogoB2B, CatalogoB2BService>();
        return builder;
    }

    public static WebApplication MapB2BIntegration(this WebApplication app)
    {
        var grpcPort = app.Configuration.GetValue("Grpc:Port", 0);
        var grpc = app.MapGrpcService<CompatibilityGrpcService>();
        // gRPC solo en su puerto h2c: en el :5050 (HTTP/1.1 en claro) no podria negociar HTTP/2.
        if (grpcPort > 0)
            grpc.RequireHost($"*:{grpcPort.ToString(CultureInfo.InvariantCulture)}");

        // WebApplication implementa IApplicationBuilder e IEndpointRouteBuilder: se castea para
        // usar la sobrecarga de endpoint routing (la que admite RequireAuthorization).
        var routes = (IEndpointRouteBuilder)app;

        // Operaciones (POST): solo para quien tenga b2b.access (rol Partner o Admin).
        routes.UseSoapEndpoint<ICatalogoB2B>(o => ConfigureSoap(o, httpGet: false))
              .WithMetadata(new HttpMethodMetadata(["POST"]))
              .RequireAuthorization(B2BPolicy)
              .WithDisplayName("SOAP B2B (operaciones)");

        // WSDL (GET ?wsdl): publico, es el contrato que el socio necesita antes de tener token.
        routes.UseSoapEndpoint<ICatalogoB2B>(o => ConfigureSoap(o, httpGet: true))
              .WithMetadata(new HttpMethodMetadata(["GET"]))
              .AllowAnonymous()
              .WithDisplayName("SOAP B2B (WSDL)");

        return app;
    }

    private static void ConfigureSoap(SoapCoreOptions o, bool httpGet)
    {
        o.Path = B2BSoap.Path;
        o.EncoderOptions = [new SoapEncoderOptions()];
        o.SoapSerializer = SoapSerializer.DataContractSerializer;
        o.HttpGetEnabled = httpGet;
        o.HttpsGetEnabled = httpGet;
        o.HttpPostEnabled = !httpGet;
        o.HttpsPostEnabled = !httpGet;
        o.IndentXml = true;
    }

    /// <summary>
    /// Suma el puerto gRPC (HTTP/2 solamente, h2c) sin perder el de la API. Un Listen explicito
    /// en ConfigureKestrel anula <c>--urls</c> / <c>ASPNETCORE_URLS</c>, asi que esas direcciones
    /// se vuelven a declarar a mano con los protocolos por defecto (HTTP/1.1 + HTTP/2): el
    /// <c>dotnet run --urls http://localhost:5050</c> y el :8080 del contenedor siguen igual.
    /// Con <c>Grpc:Port</c> = 0 no se toca Kestrel.
    /// </summary>
    private static void ConfigureGrpcPort(WebApplicationBuilder builder)
    {
        var grpcPort = builder.Configuration.GetValue("Grpc:Port", 0);
        if (grpcPort <= 0) return;

        var grpcHost = builder.Configuration["Grpc:Host"] ?? "localhost";
        var urls = Split(builder.Configuration["urls"]);
        var httpPorts = Split(builder.Configuration["http_ports"]);

        // Kestrel loguea "Overriding address(es) ..." al arrancar: es esperable, las mismas
        // direcciones se vuelven a declarar abajo.
        builder.WebHost.ConfigureKestrel(k =>
        {
            if (urls.Length > 0)
            {
                foreach (var url in urls)
                {
                    var address = BindingAddress.Parse(url);
                    var https = string.Equals(address.Scheme, "https", StringComparison.OrdinalIgnoreCase);
                    Listen(k, address.Host, address.Port, l => { if (https) l.UseHttps(); });
                }
            }
            else if (httpPorts.Length > 0)
            {
                foreach (var p in httpPorts)
                    k.ListenAnyIP(int.Parse(p, CultureInfo.InvariantCulture));
            }
            else
            {
                k.ListenLocalhost(5000); // default de Kestrel cuando no se configura nada
            }

            Listen(k, grpcHost, grpcPort, l => l.Protocols = HttpProtocols.Http2);
        });
    }

    private static void Listen(KestrelServerOptions k, string host, int port, Action<ListenOptions> configure)
    {
        host = host.Trim('[', ']');
        if (host is "+" or "*" or "0.0.0.0" or "::")
            k.ListenAnyIP(port, configure);
        else if (string.Equals(host, "localhost", StringComparison.OrdinalIgnoreCase))
            k.ListenLocalhost(port, configure);
        else if (IPAddress.TryParse(host, out var ip))
            k.Listen(ip, port, configure);
        else
            k.ListenAnyIP(port, configure); // un nombre de host cualquiera: Kestrel tambien escucha en todas
    }

    private static string[] Split(string? value)
        => string.IsNullOrWhiteSpace(value)
            ? []
            : value.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
}
