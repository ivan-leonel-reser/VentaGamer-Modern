using System.ComponentModel.DataAnnotations;
using System.Text.Json;

namespace VentaGamer.Application.Compatibility;

/// <summary>Pedido de armado negociado entre agentes (FIPA Contract Net).</summary>
public record NegotiateBuildRequest(
    [Range(1, 100000000, ErrorMessage = "El presupuesto tiene que ser mayor a 0")]
    decimal Budget,

    [StringLength(20, ErrorMessage = "El caso de uso no puede superar 20 caracteres")]
    string? UseCase,

    [MaxLength(20, ErrorMessage = "Hasta 20 componentes propios")]
    int[]? OwnedProductIds,

    [StringLength(40, ErrorMessage = "La marca no puede superar 40 caracteres")]
    string? PreferredBrand
);

/// <summary>
/// Un mensaje FIPA-ACL del transcript. <c>Performative</c> va con el nombre de la especificacion
/// (<c>cfp</c>, <c>accept-proposal</c>...). <c>ReplyWith</c> es extra al contrato minimo: permite
/// enlazar cada respuesta con el mensaje al que contesta (<c>InReplyTo</c>).
/// </summary>
public record AclMessageDto(
    long Seq,
    string Performative,
    string Sender,
    IReadOnlyList<string> Receivers,
    string ConversationId,
    string? InReplyTo,
    JsonElement Content,
    double AtMs,
    string? ReplyWith
);

public record NegotiationAgentDto(string Name, string Kind, IReadOnlyList<string> ComponentTypes);

/// <summary>
/// El armado al que llegaron los agentes (evaluado con las mismas reglas finales que el greedy y el
/// optimizador), el transcript, cuantas rondas CFP hubo y quienes participaron.
/// </summary>
public record NegotiationResultDto(
    BuildResultDto Build,
    IReadOnlyList<AclMessageDto> Transcript,
    int Rounds,
    IReadOnlyList<NegotiationAgentDto> Agents,
    double ElapsedMs
);
