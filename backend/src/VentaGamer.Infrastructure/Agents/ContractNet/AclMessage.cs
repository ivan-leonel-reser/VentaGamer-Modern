using System.Text.Json;

namespace VentaGamer.Infrastructure.Agents.ContractNet;

/// <summary>
/// Actos comunicativos de FIPA-ACL que usa el protocolo Contract Net (FIPA SC00029H).
/// El nombre en el cable es el de la especificacion: <c>cfp</c>, <c>accept-proposal</c>, etc.
/// </summary>
public enum Performative
{
    Cfp,
    Propose,
    Refuse,
    AcceptProposal,
    RejectProposal,
    InformDone,
    Failure,
    NotUnderstood,
}

public static class Performatives
{
    public static string Wire(this Performative p) => p switch
    {
        Performative.Cfp => "cfp",
        Performative.Propose => "propose",
        Performative.Refuse => "refuse",
        Performative.AcceptProposal => "accept-proposal",
        Performative.RejectProposal => "reject-proposal",
        Performative.InformDone => "inform-done",
        Performative.Failure => "failure",
        Performative.NotUnderstood => "not-understood",
        _ => p.ToString().ToLowerInvariant(),
    };
}

/// <summary>
/// Mensaje FIPA-ACL. Los agentes NO comparten objetos: el contenido viaja serializado en JSON
/// (<see cref="Language"/>) y se interpreta con la ontologia comun <see cref="Ontology"/>, que es
/// el vocabulario del motor de compatibilidad (tipos de componente, precios, ids del catalogo).
/// <see cref="Seq"/> y <see cref="AtMs"/> los estampa la plataforma al enviar: dan el orden total
/// del transcript.
/// </summary>
public sealed record AclMessage
{
    public const string ContractNetProtocol = "fipa-contract-net";
    public const string JsonLanguage = "json";
    public const string PcOntology = "ventagamer-pc-v1";

    public required Performative Performative { get; init; }
    public required string Sender { get; init; }
    public required IReadOnlyList<string> Receivers { get; init; }
    public required string ConversationId { get; init; }
    public string? ReplyWith { get; init; }
    public string? InReplyTo { get; init; }
    /// <summary>Plazo para contestar (solo en el CFP).</summary>
    public DateTimeOffset? ReplyBy { get; init; }
    public string Protocol { get; init; } = ContractNetProtocol;
    public string Language { get; init; } = JsonLanguage;
    public string Ontology { get; init; } = PcOntology;
    public JsonElement Content { get; init; }

    public long Seq { get; init; }
    public double AtMs { get; init; }

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static JsonElement Encode<T>(T content) => JsonSerializer.SerializeToElement(content, Json);

    public T? Decode<T>()
    {
        try { return Content.ValueKind == JsonValueKind.Undefined ? default : Content.Deserialize<T>(Json); }
        catch (JsonException) { return default; }
    }

    /// <summary>Respuesta a este mensaje: misma conversacion, in-reply-to = su reply-with.</summary>
    public AclMessage Reply(string sender, Performative performative, object content, string? replyWith = null) => new()
    {
        Performative = performative,
        Sender = sender,
        Receivers = [Sender],
        ConversationId = ConversationId,
        InReplyTo = ReplyWith,
        ReplyWith = replyWith,
        Protocol = Protocol,
        Content = Encode(content),
    };
}
