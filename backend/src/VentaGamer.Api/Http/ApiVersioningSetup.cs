using Asp.Versioning;
using Microsoft.AspNetCore.Mvc.ApplicationModels;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;

namespace VentaGamer.Api.Http;

/// <summary>
/// Versionado de la API (U4). Cada ruta <c>api/...</c> queda tambien publicada como
/// <c>api/v1/...</c>: los clientes nuevos usan la version explicita y los existentes (el frontend,
/// la app movil) siguen andando con la ruta sin version, que equivale a la vigente (1.0).
/// La respuesta informa <c>api-supported-versions</c>; cuando exista una v2, la v1 se marca como
/// deprecada (header <c>api-deprecated-versions</c>) antes de retirarla.
/// </summary>
public static class ApiVersioningSetup
{
    public static IServiceCollection AddVentaGamerApiVersioning(this IServiceCollection services)
    {
        services.AddApiVersioning(o =>
            {
                o.DefaultApiVersion = new ApiVersion(1, 0);
                o.AssumeDefaultVersionWhenUnspecified = true;
                o.ReportApiVersions = true;
                o.ApiVersionReader = ApiVersionReader.Combine(
                    new UrlSegmentApiVersionReader(),
                    new HeaderApiVersionReader("X-Api-Version"));
            })
            .AddMvc()
            .AddApiExplorer(o =>
            {
                o.GroupNameFormat = "'v'V";
                o.SubstituteApiVersionInUrl = true;
            });
        return services;
    }

    /// <summary>Convencion MVC: agrega la ruta versionada al lado de cada ruta "api/...".</summary>
    public sealed class VersionedRouteConvention : IApplicationModelConvention
    {
        public void Apply(ApplicationModel application)
        {
            foreach (var controller in application.Controllers)
            {
                var routed = controller.Selectors.Where(s => s.AttributeRouteModel?.Template?.StartsWith("api/", StringComparison.Ordinal) == true).ToList();
                foreach (var selector in routed)
                {
                    var template = selector.AttributeRouteModel!.Template!;
                    controller.Selectors.Add(new SelectorModel
                    {
                        AttributeRouteModel = new AttributeRouteModel { Template = "api/v{version:apiVersion}/" + template["api/".Length..] },
                    });
                }
            }
        }
    }

    /// <summary>En el documento OpenAPI solo se publican las rutas versionadas (sin duplicados).</summary>
    public sealed class OnlyVersionedPathsTransformer : IOpenApiDocumentTransformer
    {
        public Task TransformAsync(OpenApiDocument document, OpenApiDocumentTransformerContext context, CancellationToken cancellationToken)
        {
            var legacy = document.Paths.Keys
                .Where(p => p.StartsWith("/api/", StringComparison.Ordinal) && !p.StartsWith("/api/v1/", StringComparison.Ordinal)
                            && document.Paths.ContainsKey("/api/v1/" + p["/api/".Length..]))
                .ToList();
            foreach (var path in legacy) document.Paths.Remove(path);
            return Task.CompletedTask;
        }
    }
}
