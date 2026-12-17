using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;

namespace VentaGamer.Api.OpenApi;

/// <summary>
/// Declara el esquema Bearer (JWT) en el documento OpenAPI para que el Swagger UI muestre
/// el boton "Authorize" y los clientes generados sepan que endpoints piden token.
/// </summary>
internal sealed class BearerSecuritySchemeTransformer : IOpenApiDocumentTransformer
{
    public const string SchemeName = "Bearer";

    public Task TransformAsync(OpenApiDocument document, OpenApiDocumentTransformerContext context, CancellationToken cancellationToken)
    {
        document.Info.Title = "VentaGamer API";
        document.Info.Description = "API REST de VentaGamer (catalogo, carrito, pedidos, armado de PC, administracion).";

        document.Components ??= new OpenApiComponents();
        document.Components.SecuritySchemes ??= new Dictionary<string, IOpenApiSecurityScheme>();
        document.Components.SecuritySchemes[SchemeName] = new OpenApiSecurityScheme
        {
            Type = SecuritySchemeType.Http,
            Scheme = "bearer",
            BearerFormat = "JWT",
            Description = "Pega el JWT (sin el prefijo 'Bearer ').",
        };

        document.Security ??= [];
        document.Security.Add(new OpenApiSecurityRequirement
        {
            [new OpenApiSecuritySchemeReference(SchemeName, document)] = [],
        });

        return Task.CompletedTask;
    }
}
