using System.Text.Json;
using VentaGamer.Application.Ai;
using VentaGamer.Application.Compatibility;

namespace VentaGamer.Infrastructure.Ai.Tools;

/// <summary>
/// Arma una build completa por presupuesto. Envuelve <c>POST /api/compatibility/build</c>:
/// el bot NO decide compatibilidades, se las pide al mismo motor que usa el carrito.
/// </summary>
public class ArmarPcTool : IAiTool
{
    private readonly ICompatibilityService _compat;
    private readonly IComponentResolver _resolver;

    public ArmarPcTool(ICompatibilityService compat, IComponentResolver resolver)
    {
        _compat = compat;
        _resolver = resolver;
    }

    public string Name => "armar_pc";

    public string Description =>
        "Arma una PC completa y compatible para un presupuesto y un caso de uso. " +
        "Devuelve los componentes elegidos con precio, el total, cuanto sobra del presupuesto, " +
        "las advertencias activas y el motivo de cada eleccion. " +
        "Usala SIEMPRE que el usuario pida 'armame una PC', 'que me llevo con X plata' o similar.";

    public IReadOnlyCollection<string> RequiredPermissions => new[] { "products.read" };

    public object ParametersSchema => new
    {
        type = "object",
        properties = new
        {
            presupuesto = new { type = "number", description = "Presupuesto total en USD" },
            caso_uso = new
            {
                type = "string",
                @enum = new[] { "gaming1080", "gaming1440", "gaming4k", "oficina", "streaming", "edicion" },
                description = "Para que la va a usar. Default gaming1080.",
            },
            ya_tengo = new
            {
                type = "array",
                items = new { type = "string" },
                description = "Componentes que el usuario YA tiene, en lenguaje natural (ej: ['ryzen 5 5600', 'fuente 650w']). No se compran: se usan como restriccion.",
            },
            marca_preferida = new { type = "string", description = "Marca preferida (opcional)" },
        },
        required = new[] { "presupuesto" },
    };

    public async Task<AiToolResult> ExecuteAsync(JsonElement args, AiToolContext ctx, CancellationToken ct)
    {
        // Lectura defensiva: los modelos chicos mandan el numero como string ("1000") mas seguido de lo que uno espera.
        var budget = ToolArgs.Decimal(args, "presupuesto");
        if (budget is not > 0)
            return new AiToolResult(false, "Falta el presupuesto (un numero mayor a 0 en USD).");

        var useCase = ToolArgs.String(args, "caso_uso");
        var brand = ToolArgs.String(args, "marca_preferida");

        var declarados = ToolArgs.StringArray(args, "ya_tengo");
        var matches = await _resolver.ResolveManyAsync(declarados, ct);
        var ownedIds = matches.Where(m => m.Found && m.ProductId is not null).Select(m => m.ProductId!.Value).ToList();
        var noEncontrados = matches.Where(m => !m.Found).Select(m => m.Query).ToList();

        var build = await _compat.BuildAsync(budget.Value, useCase ?? "gaming1080", ownedIds, brand, ct);

        return new AiToolResult(true, JsonSerializer.Serialize(new
        {
            caso_uso = build.UseCase,
            presupuesto = build.Budget,
            total_a_pagar = build.Total,
            sobrante = build.Remaining,
            consumo_estimado_watts = build.EstimatedWatts,
            fuente_recomendada_watts = build.RecommendedPsuWatts,
            componentes = build.Items.Select(i => new
            {
                tipo = i.ComponentType,
                id = i.ProductId,
                titulo = i.Title,
                precio = i.Price,
                ya_lo_tenia = i.AlreadyOwned,
                motivo = i.Reason,
            }),
            faltantes = build.MissingTypes,
            incompatibilidades = build.Violations.Select(v => new { v.Code, v.Message }),
            advertencias = build.Warnings.Select(w => new { w.Code, w.Message }),
            notas = build.Notes,
            no_encontrados_en_catalogo = noEncontrados,
            resumen = build.Summary,
        }));
    }
}
