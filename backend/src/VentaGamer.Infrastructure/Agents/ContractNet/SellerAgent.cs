using System.Threading.Channels;
using VentaGamer.Application.Compatibility;
using VentaGamer.Domain.Enums;
using VentaGamer.Infrastructure.Compatibility;

namespace VentaGamer.Infrastructure.Agents.ContractNet;

/// <summary>
/// Participante del Contract Net: representa a una MARCA y vende solo sus productos. Es reactivo
/// (contesta lo que le preguntan) pero con criterio propio: evalua la compatibilidad con la
/// ontologia compartida (<see cref="CompatibilityProfile"/>) y decide que ofrecer sin saber que
/// ofrecen los demas.
/// <para>
/// No conoce el inventario de otras marcas: para entender el contexto del CFP (ids ya elegidos)
/// consulta el registro publico de fichas tecnicas, que es parte del entorno.
/// </para>
/// </summary>
public sealed class SellerAgent : Agent
{
    private readonly IReadOnlyList<ComponentSnapshot> _stock;
    private readonly IReadOnlyDictionary<int, ComponentSnapshot> _specRegistry;
    private readonly Dictionary<string, ProposeContent> _pending = new(StringComparer.Ordinal);

    public SellerAgent(string brand, IReadOnlyList<ComponentSnapshot> stock, IReadOnlyDictionary<int, ComponentSnapshot> specRegistry)
        : base(NameFor(brand))
    {
        Brand = brand;
        _stock = stock;
        _specRegistry = specRegistry;
        ComponentTypes = stock.Select(s => s.ComponentType).Distinct().Order().Select(t => t.ToString()).ToList();
    }

    public string Brand { get; }

    public override string Kind => "seller";

    public override IReadOnlyList<string> ComponentTypes { get; }

    public static string NameFor(string brand)
    {
        var slug = new string(brand.ToLowerInvariant().Select(c => char.IsLetterOrDigit(c) ? c : '-').ToArray()).Trim('-');
        while (slug.Contains("--", StringComparison.Ordinal)) slug = slug.Replace("--", "-", StringComparison.Ordinal);
        return $"vendedor-{slug}";
    }

    protected internal override async Task RunAsync(ChannelReader<AclMessage> inbox, CancellationToken ct)
    {
        await foreach (var msg in inbox.ReadAllAsync(ct))
        {
            switch (msg.Performative)
            {
                case Performative.Cfp: OnCfp(msg); break;
                case Performative.AcceptProposal: OnAccept(msg); break;
                // Un reject o el failure del iniciador cierran la conversacion: se olvida la oferta.
                case Performative.RejectProposal or Performative.Failure: _pending.Remove(msg.ConversationId); break;
                case Performative.NotUnderstood: break; // nunca contestar un not-understood: evita bucles
                default:
                    Platform.Send(msg.Reply(Name, Performative.NotUnderstood,
                        new NotUnderstoodContent($"No espero '{msg.Performative.Wire()}' en {msg.Protocol}")));
                    break;
            }
        }
    }

    private void OnCfp(AclMessage cfp)
    {
        if (cfp.Ontology != AclMessage.PcOntology || cfp.Language != AclMessage.JsonLanguage)
        {
            Platform.Send(cfp.Reply(Name, Performative.NotUnderstood,
                new NotUnderstoodContent($"Solo hablo {AclMessage.PcOntology} en {AclMessage.JsonLanguage}")));
            return;
        }

        var call = cfp.Decode<CfpContent>();
        if (call is null || !Enum.TryParse<ComponentType>(call.ComponentType, out var type))
        {
            Platform.Send(cfp.Reply(Name, Performative.NotUnderstood, new NotUnderstoodContent("CFP sin tipo de componente valido")));
            return;
        }

        var decision = Evaluate(call, type);
        if (decision is null)
        {
            Platform.Send(cfp.Reply(Name, Performative.Refuse, new RefuseContent(RefuseReason(call, type))));
            return;
        }

        _pending[cfp.ConversationId] = decision;
        Platform.Send(cfp.Reply(Name, Performative.Propose, decision, replyWith: $"{cfp.ConversationId}/{Name}"));
    }

    /// <summary>
    /// Misma politica que <see cref="BuildPlanner"/>, pero solo sobre MI stock: lo mas caro dentro
    /// de la franja; si nada entra, lo mas barato que deja la reserva; si tampoco, lo mas barato que
    /// entra en lo que queda (avisando que se come la reserva).
    /// </summary>
    private ProposeContent? Evaluate(CfpContent call, ComponentType type)
    {
        var pool = Compatible(call, type);
        if (pool.Count == 0) return null;

        var ceiling = Math.Min(call.BandMax, call.Affordable);
        var inBand = pool.Where(p => p.Price <= ceiling).OrderByDescending(p => p.Price).ThenBy(p => p.ProductId).FirstOrDefault();
        if (inBand is not null) return Offer(inBand, call, Tiers.InBand);

        var outOfBand = pool.Where(p => p.Price <= call.Affordable).OrderBy(p => p.Price).ThenBy(p => p.ProductId).FirstOrDefault();
        if (outOfBand is not null) return Offer(outOfBand, call, Tiers.OutOfBand);

        var reserve = pool.Where(p => p.Price <= call.Remaining).OrderBy(p => p.Price).ThenBy(p => p.ProductId).FirstOrDefault();
        return reserve is null ? null : Offer(reserve, call, Tiers.UsesReserve);
    }

    private List<ComponentSnapshot> Compatible(CfpContent call, ComponentType type)
    {
        var context = call.ContextProductIds.Where(_specRegistry.ContainsKey).Select(id => _specRegistry[id]).ToList();
        var profile = CompatibilityProfile.From(context);
        var taken = call.ContextProductIds.ToHashSet();

        return _stock
            .Where(p => p.ComponentType == type)
            .Where(p => !taken.Contains(p.ProductId))
            .Where(profile.Satisfies)
            .Where(p => !call.RequiresIntegratedGraphics || p.HasIntegratedGraphics == true)
            .ToList();
    }

    private static ProposeContent Offer(ComponentSnapshot p, CfpContent call, string tier)
    {
        var why = tier switch
        {
            Tiers.InBand => $"lo mejor que tengo dentro de la franja (hasta {Math.Min(call.BandMax, call.Affordable):0.00})",
            Tiers.OutOfBand => $"no tengo nada en la franja: es lo mas barato compatible que deja la reserva",
            _ => $"solo entra comiendose la reserva de lo que falta",
        };
        return new ProposeContent(p.ProductId, p.Title, p.Brand, p.ComponentType.ToString(), p.Price, tier == Tiers.InBand, tier, why);
    }

    private string RefuseReason(CfpContent call, ComponentType type)
    {
        var ofType = _stock.Where(p => p.ComponentType == type).ToList();
        if (ofType.Count == 0) return $"No vendo {SpecMapper.Label(type)}";

        var compatible = Compatible(call, type);
        if (compatible.Count == 0)
            return $"No tengo {SpecMapper.Label(type)} compatible con el armado (revise {ofType.Count} en stock)";

        var cheapest = compatible.Min(p => p.Price);
        return $"Lo mas barato compatible que tengo sale {cheapest:0.00} y quedan {call.Remaining:0.00}";
    }

    private void OnAccept(AclMessage accept)
    {
        var deal = accept.Decode<AcceptContent>();
        _pending.Remove(accept.ConversationId, out var offered);
        if (deal is null || offered is null || offered.ProductId != deal.ProductId)
        {
            Platform.Send(accept.Reply(Name, Performative.Failure,
                new FailureContent(offered?.ComponentType ?? "?", "No tengo esa propuesta vigente", 0, 0, 0)));
            return;
        }

        Platform.Send(accept.Reply(Name, Performative.InformDone,
            new InformDoneContent(offered.ProductId, offered.Title, offered.Price, "Reservado para el armado")));
    }
}
