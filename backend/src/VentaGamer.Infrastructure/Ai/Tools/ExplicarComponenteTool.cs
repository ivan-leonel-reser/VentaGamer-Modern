using System.Text.Json;
using VentaGamer.Application.Ai;
using VentaGamer.Application.Compatibility;
using VentaGamer.Infrastructure.Compatibility;

namespace VentaGamer.Infrastructure.Ai.Tools;

/// <summary>
/// Glosario en criollo + ficha tecnica. Sirve para dos preguntas distintas:
/// "que es el socket?" (glosario) y "que es la B550 TOMAHAWK?" (ficha del catalogo).
/// </summary>
public class ExplicarComponenteTool : IAiTool
{
    private readonly ICompatibilityService _compat;
    private readonly IComponentResolver _resolver;

    public ExplicarComponenteTool(ICompatibilityService compat, IComponentResolver resolver)
    {
        _compat = compat;
        _resolver = resolver;
    }

    public string Name => "explicar_componente";

    public string Description =>
        "Explica en criollo un concepto de armado de PC (socket, DDR4 vs DDR5, TDP, form factor, " +
        "M.2, VRAM, watts de la fuente, etc.) o describe un producto concreto del catalogo con su ficha tecnica.";

    public IReadOnlyCollection<string> RequiredPermissions => new[] { "products.read" };

    public object ParametersSchema => new
    {
        type = "object",
        properties = new
        {
            termino = new
            {
                type = "string",
                description = "Concepto a explicar ('socket', 'ddr5', 'tdp') o nombre de un producto ('B550 TOMAHAWK')",
            },
        },
        required = new[] { "termino" },
    };

    /// <summary>Glosario. Las claves se buscan normalizadas (sin acentos, en minusculas).</summary>
    private static readonly (string[] Keys, string Text)[] Glossary =
    {
        (new[] { "socket", "zocalo" },
            "El socket es el conector fisico donde entra el procesador en la placa madre. Si no coincide, no entra: " +
            "un Ryzen AM4 no va en una placa AM5 ni en una LGA1700 de Intel. Es la primera compatibilidad que hay que cerrar."),

        (new[] { "ddr4", "ddr5", "ddr4 vs ddr5", "tipo de memoria", "memoria" },
            "DDR4 y DDR5 son generaciones de memoria RAM: los modulos son fisicamente distintos y no se mezclan. " +
            "Cada placa acepta una sola de las dos. DDR5 es mas rapida y mas cara; DDR4 sigue siendo excelente para 1080p " +
            "y abarata todo el armado. Algunos CPU Intel (12/13/14) soportan las dos, pero la placa define cual usas."),

        (new[] { "tdp", "consumo", "watts del procesador" },
            "El TDP son los watts de calor que tira el componente a full. Sirve para dos cosas: elegir un cooler que " +
            "lo pueda disipar y calcular cuanta fuente necesitas. En la practica: consumo = TDP del CPU + TDP de la GPU + " +
            "unos 75W de placa, RAM, discos y ventiladores."),

        (new[] { "form factor", "formato", "atx", "microatx", "miniitx" },
            "El form factor es el tamano de la placa madre: ATX (grande), MicroATX (mediana) y MiniITX (chica). " +
            "El gabinete lista cuales acepta: en uno ATX entran las tres, en uno MiniITX solo la chica. " +
            "Una placa mas grande suele traer mas slots de RAM, mas M.2 y mas puertos."),

        (new[] { "m2", "m.2", "nvme", "sata", "ssd", "almacenamiento" },
            "M.2 es la ranura donde se enchufa un SSD NVMe, que es el disco mas rapido y no lleva cables. " +
            "SATA es el formato viejo (SSD de 2.5 pulgadas o discos mecanicos), mas lento pero mas barato por GB. " +
            "Si compras un NVMe, la placa tiene que tener al menos un slot M.2 libre."),

        (new[] { "vram", "memoria de video" },
            "La VRAM es la memoria de la placa de video. Manda para texturas y resoluciones altas: " +
            "8GB alcanzan para 1080p, 12GB es el punto comodo para 1440p y para 4K conviene 16GB o mas."),

        (new[] { "fuente", "psu", "watts", "80 plus", "certificacion" },
            "La fuente le da energia a todo. La regla practica es tener un 25% de margen sobre el consumo estimado: " +
            "si el equipo tira 400W, una fuente de 500-550W esta bien. La certificacion 80+ (White, Bronze, Gold, Platinum) " +
            "mide la eficiencia: mas alta = menos calor y menos luz gastada, no mas potencia."),

        (new[] { "chipset", "b550", "b650", "z790" },
            "El chipset es el 'modelo' de la placa dentro de un socket: define overclock, cantidad de lineas PCIe y " +
            "puertos. Ejemplos: B550/B650 son la gama media (lo que compra casi todo el mundo), X670E y Z790 son la gama " +
            "alta con mas conectividad."),

        (new[] { "cooler", "refrigeracion", "disipador", "watercooling", "aio" },
            "El cooler mantiene fresco al procesador. Los de aire son torres con ventilador (baratos y confiables) y los " +
            "AIO son refrigeracion liquida cerrada (mejor para CPU de mas de 150W). Hay que mirar tres cosas: que soporte " +
            "tu socket, que disipe el TDP del CPU y que la altura entre en el gabinete."),

        (new[] { "pcie", "pci express", "4.0", "5.0" },
            "PCIe es el bus por donde se conectan la placa de video y los SSD NVMe. Las versiones son retrocompatibles: " +
            "una GPU PCIe 4.0 anda en una placa 3.0, solo que con menos ancho de banda (en gaming la diferencia es minima)."),

        (new[] { "dual channel", "kit", "modulos" },
            "La RAM rinde bastante mas en dual channel, o sea con dos modulos iguales en vez de uno solo. Por eso los kits " +
            "vienen 2x8 o 2x16. Ojo con los slots de la placa: si tiene 2 y pones un kit de 4 modulos, no entra."),

        (new[] { "graficos integrados", "igpu", "video integrado", "apu" },
            "Algunos procesadores traen video integrado (los Ryzen con G al final, casi todos los Intel sin F). Si el tuyo " +
            "NO lo trae y no compras placa de video, la PC arranca pero no da imagen."),

        (new[] { "holgura", "entra justo", "largo de gpu" },
            "Que una placa de video entre en el gabinete por 2mm significa que fisicamente entra, pero vas a pelear con los " +
            "cables de alimentacion y con el flujo de aire. Por eso avisamos cuando el margen es menor a 15mm: no bloquea la " +
            "compra, pero conviene saberlo antes."),

        (new[] { "compatibilidad", "reglas" },
            "Las reglas que revisamos son 16: socket CPU-placa, tipo de memoria (RAM-placa y RAM-CPU), cantidad de modulos y " +
            "capacidad maxima, form factor placa-gabinete, largo de GPU y altura de cooler contra el gabinete, socket del " +
            "cooler, disipacion del cooler, watts de la fuente, slot M.2 para NVMe, velocidad de RAM soportada, video " +
            "integrado, cooler incluido y holguras ajustadas."),
    };

    public async Task<AiToolResult> ExecuteAsync(JsonElement args, AiToolContext ctx, CancellationToken ct)
    {
        var termino = ToolArgs.String(args, "termino")?.Trim();
        if (string.IsNullOrWhiteSpace(termino))
            return new AiToolResult(false, "Falta el termino a explicar.");

        var norm = ComponentResolver.Normalize(termino);

        // Primero match exacto de la clave, despues "contiene": asi "que es el socket?"
        // cae en socket sin que "ddr5" le gane por casualidad.
        string? entry = null;
        foreach (var g in Glossary)
        {
            if (g.Keys.Any(k => norm == ComponentResolver.Normalize(k))) { entry = g.Text; break; }
        }
        if (entry is null)
        {
            foreach (var g in Glossary)
            {
                if (g.Keys.Any(k => norm.Contains(ComponentResolver.Normalize(k)))) { entry = g.Text; break; }
            }
        }

        if (entry is not null)
            return new AiToolResult(true, JsonSerializer.Serialize(new { termino, tipo = "glosario", explicacion = entry }));

        // No es un concepto: probamos si es un producto del catalogo.
        var match = await _resolver.ResolveAsync(termino, ct);
        if (!match.Found || match.ProductId is null)
            return new AiToolResult(true, JsonSerializer.Serialize(new
            {
                termino,
                tipo = "desconocido",
                mensaje = $"No tengo una explicacion para '{termino}' ni lo encontre en el catalogo. " +
                          "No inventes specs: decile al usuario que no lo tenemos y ofrecele buscar por tipo de componente.",
            }));

        var spec = await _compat.GetSpecAsync(match.ProductId.Value, ct);
        if (spec is null)
            return new AiToolResult(true, JsonSerializer.Serialize(new
            {
                termino, tipo = "producto_sin_ficha", producto = match.Title, id = match.ProductId,
            }));

        return new AiToolResult(true, JsonSerializer.Serialize(new
        {
            termino,
            tipo = "producto",
            id = spec.ProductId,
            titulo = spec.Title,
            componente = spec.ComponentType,
            marca = spec.Brand,
            modelo = spec.Model,
            descripcion = spec.Description,
            specs = spec.Chips.Select(c => $"{c.Label}: {c.Value}"),
            precio = match.Price,
            stock = match.Stock,
        }));
    }
}
