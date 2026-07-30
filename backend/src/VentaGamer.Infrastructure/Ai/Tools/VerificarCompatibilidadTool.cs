using System.Text.Json;
using VentaGamer.Application.Ai;
using VentaGamer.Application.Compatibility;

namespace VentaGamer.Infrastructure.Ai.Tools;

/// <summary>
/// Veredicto de compatibilidad sobre una lista de componentes. Es la tool que el bot
/// TIENE que llamar antes de afirmar que dos cosas encajan.
/// </summary>
public class VerificarCompatibilidadTool : IAiTool
{
    private readonly ICompatibilityService _compat;
    private readonly IComponentResolver _resolver;

    public VerificarCompatibilidadTool(ICompatibilityService compat, IComponentResolver resolver)
    {
        _compat = compat;
        _resolver = resolver;
    }

    public string Name => "verificar_compatibilidad";

    public string Description =>
        "Verifica si un conjunto de componentes es compatible entre si. Acepta ids de producto " +
        "y/o nombres en lenguaje natural. Devuelve las reglas que fallan (R1..R16) con el motivo, " +
        "las advertencias, los tipos que faltan y el consumo estimado. " +
        "OBLIGATORIO llamarla antes de afirmar que dos componentes encajan.";

    public IReadOnlyCollection<string> RequiredPermissions => new[] { "products.read" };

    public object ParametersSchema => new
    {
        type = "object",
        properties = new
        {
            componentes = new
            {
                type = "array",
                items = new { type = "string" },
                description = "Componentes por nombre (ej: ['ryzen 5 5600', 'B550 TOMAHAWK', 'vengeance lpx ddr4'])",
            },
            product_ids = new
            {
                type = "array",
                items = new { type = "integer" },
                description = "Ids de producto del catalogo (si ya los conoces)",
            },
        },
    };

    public async Task<AiToolResult> ExecuteAsync(JsonElement args, AiToolContext ctx, CancellationToken ct)
    {
        var ids = ToolArgs.IntArray(args, "product_ids").ToList();
        var nombres = ToolArgs.StringArray(args, "componentes");

        var matches = await _resolver.ResolveManyAsync(nombres, ct);
        ids.AddRange(matches.Where(m => m.Found && m.ProductId is not null).Select(m => m.ProductId!.Value));

        var noEncontrados = matches.Where(m => !m.Found).Select(m => new { m.Query, m.Message }).ToList();

        if (ids.Count == 0)
        {
            return new AiToolResult(true, JsonSerializer.Serialize(new
            {
                compatible = (bool?)null,
                mensaje = "No pude identificar ningun componente del catalogo con esos nombres. No inventes compatibilidades: pedile al usuario marca y modelo.",
                no_encontrados = noEncontrados,
            }));
        }

        var check = await _compat.CheckAsync(ids.Distinct().ToList(), ct);

        return new AiToolResult(true, JsonSerializer.Serialize(new
        {
            compatible = check.IsCompatible,
            resumen = check.Summary,
            componentes = check.Items.Select(i => new { i.ComponentType, i.ProductId, i.Title, i.Price }),
            incompatibilidades = check.Violations.Select(v => new { v.Code, v.Rule, v.Message }),
            advertencias = check.Warnings.Select(w => new { w.Code, w.Rule, w.Message }),
            conflictos = check.Conflicts,
            faltantes = check.MissingTypes,
            total = check.Total,
            consumo_estimado_watts = check.EstimatedWatts,
            fuente_recomendada_watts = check.RecommendedPsuWatts,
            restricciones_activas = check.Profile.Summary,
            no_encontrados = noEncontrados,
        }));
    }
}
