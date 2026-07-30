using System.Text.Json;
using VentaGamer.Application.Ai;
using VentaGamer.Application.Compatibility;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Infrastructure.Ai.Tools;

/// <summary>
/// "Que placa le va a mi 5600?" — candidatos de un tipo compatibles con TODO lo que el
/// usuario declara tener. Las restricciones se acumulan: si dice 5600 + RAM DDR4, las
/// placas devueltas cumplen las dos condiciones, no una sola.
/// </summary>
public class BuscarCompatiblesTool : IAiTool
{
    private readonly ICompatibilityService _compat;
    private readonly IComponentResolver _resolver;

    public BuscarCompatiblesTool(ICompatibilityService compat, IComponentResolver resolver)
    {
        _compat = compat;
        _resolver = resolver;
    }

    public string Name => "buscar_compatibles";

    public string Description =>
        "Devuelve los productos de un tipo (Cpu, Motherboard, Ram, Gpu, Storage, PowerSupply, Case, Cooler) " +
        "que son compatibles con lo que el usuario ya tiene o eligio. Cada resultado viene con el motivo " +
        "de por que es compatible y con avisos si entra justo.";

    public IReadOnlyCollection<string> RequiredPermissions => new[] { "products.read" };

    public object ParametersSchema => new
    {
        type = "object",
        properties = new
        {
            tipo = new
            {
                type = "string",
                @enum = new[] { "Cpu", "Motherboard", "Ram", "Gpu", "Storage", "PowerSupply", "Case", "Cooler", "Monitor", "Peripheral" },
                description = "Tipo de componente que se busca",
            },
            ya_tengo = new
            {
                type = "array",
                items = new { type = "string" },
                description = "Lo que el usuario ya tiene o eligio, en lenguaje natural (ej: ['ryzen 5 5600', 'vengeance lpx ddr4'])",
            },
            product_ids = new
            {
                type = "array",
                items = new { type = "integer" },
                description = "Ids del catalogo que ya estan elegidos (opcional)",
            },
            precio_max = new { type = "number", description = "Precio maximo en USD (opcional)" },
        },
        required = new[] { "tipo" },
    };

    public async Task<AiToolResult> ExecuteAsync(JsonElement args, AiToolContext ctx, CancellationToken ct)
    {
        var tipoRaw = ToolArgs.String(args, "tipo");
        if (!Enum.TryParse<ComponentType>(tipoRaw, ignoreCase: true, out var tipo) || !Enum.IsDefined(tipo))
            return new AiToolResult(false,
                $"Tipo invalido '{tipoRaw}'. Validos: {string.Join(", ", Enum.GetNames<ComponentType>())}");

        var ids = ToolArgs.IntArray(args, "product_ids").ToList();
        var nombres = ToolArgs.StringArray(args, "ya_tengo");
        var matches = await _resolver.ResolveManyAsync(nombres, ct);
        ids.AddRange(matches.Where(m => m.Found && m.ProductId is not null).Select(m => m.ProductId!.Value));

        var maxPrice = ToolArgs.Decimal(args, "precio_max");
        var noResueltos = matches.Where(m => !m.Found).Select(m => m.Query).ToList();

        // El usuario declaro tener cosas y no se resolvio ninguna: sin restricciones el listado sale
        // completo y el bot podria presentarlo como "compatible con lo tuyo" sin haber mirado nada.
        // Se corta antes de responder para que el modelo pida marca y modelo.
        if (ids.Count == 0 && noResueltos.Count > 0)
        {
            return new AiToolResult(true, JsonSerializer.Serialize(new
            {
                advertencia = "NO_SE_RESOLVIO_NINGUN_COMPONENTE",
                mensaje = "No identifique en el catalogo nada de lo que el usuario dice tener, asi que no hay ninguna " +
                          "restriccion aplicada y este listado NO esta filtrado por compatibilidad. No digas que estos " +
                          "productos le sirven: pedile marca y modelo exactos de lo que ya tiene.",
                no_encontrados = noResueltos,
            }));
        }

        var candidatos = await _compat.GetCandidatesAsync(tipo, ids.Distinct().ToList(), maxPrice, 10, ct);

        if (candidatos.Count == 0)
        {
            return new AiToolResult(true, JsonSerializer.Serialize(new
            {
                total = 0,
                mensaje = "No hay productos de ese tipo compatibles con lo que tiene el usuario dentro de esos filtros. " +
                          "Proba relajando el precio o revisa si hay un conflicto entre lo que ya eligio.",
                no_encontrados = noResueltos,
            }));
        }

        return new AiToolResult(true, JsonSerializer.Serialize(new
        {
            tipo = tipo.ToString(),
            total = candidatos.Count,
            items = candidatos.Select(c => new
            {
                id = c.ProductId,
                titulo = c.Title,
                precio = c.Price,
                stock = c.Stock,
                motivo = c.Reason,
                avisos = c.Warnings,
                specs = c.Chips.Select(ch => $"{ch.Label}: {ch.Value}"),
            }),
            no_encontrados = noResueltos,
        }));
    }
}
