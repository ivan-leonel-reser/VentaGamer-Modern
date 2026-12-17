using System.Text.Json;
using VentaGamer.Application.Ai;
using VentaGamer.Application.Common;

namespace VentaGamer.Infrastructure.Ai.Tools;

/// <summary>
/// Unica tool de ESCRITURA del asistente, y no escribe: deja una propuesta que el usuario tiene
/// que confirmar con un boton (ver <see cref="AiActionService"/>). Asi el modelo puede ser util
/// ("¿te lo agrego?") sin que un prompt injection o una alucinacion toque el carrito.
/// </summary>
public class ProponerAgregarCarritoTool : IAiTool
{
    private readonly IAiActionService _actions;

    public ProponerAgregarCarritoTool(IAiActionService actions) => _actions = actions;

    public string Name => "proponer_agregar_al_carrito";

    public string Description =>
        "Propone agregar un producto al carrito del usuario. NO lo agrega: el usuario ve un boton para " +
        "confirmar o rechazar. Usala solo si el usuario pidio agregar algo. Despues decile que confirme " +
        "en pantalla; nunca digas que ya quedo agregado.";

    public IReadOnlyCollection<string> RequiredPermissions => new[] { "cart.use" };

    public object ParametersSchema => new
    {
        type = "object",
        properties = new
        {
            product_id = new { type = "integer", description = "ID del producto (sacalo de buscar_productos)" },
            cantidad = new { type = "integer", description = "Unidades, de 1 a 10. Por defecto 1" },
        },
        required = new[] { "product_id" },
    };

    public async Task<AiToolResult> ExecuteAsync(JsonElement args, AiToolContext ctx, CancellationToken ct)
    {
        if (ToolArgs.Int(args, "product_id") is not { } productId)
            return new AiToolResult(false, "Falta product_id (entero). Busca el producto primero con buscar_productos.");
        var quantity = ToolArgs.Int(args, "cantidad") ?? 1;

        try
        {
            var action = await _actions.ProposeAddToCartAsync(ctx.UserId, productId, quantity, ct);
            return new AiToolResult(true, JsonSerializer.Serialize(new
            {
                propuesta = action.Id,
                estado = "esperando_confirmacion_del_usuario",
                resumen = action.Summary,
                instruccion = "Decile al usuario que confirme o rechace con el boton que aparecio en pantalla. Todavia NO se agrego nada.",
            }));
        }
        catch (AppException ex)
        {
            return new AiToolResult(false, $"No se pudo proponer: {ex.Message}");
        }
    }
}
