using System.Threading.Channels;
using VentaGamer.Application.Compatibility;
using VentaGamer.Domain.Enums;
using VentaGamer.Infrastructure.Compatibility;

namespace VentaGamer.Infrastructure.Agents.ContractNet;

/// <summary>Lo que el comprador termino contratando.</summary>
public sealed record BuyerOutcome(
    IReadOnlyDictionary<ComponentType, ComponentSnapshot> Chosen,
    IReadOnlyDictionary<ComponentType, string> Reasons,
    IReadOnlyList<string> Notes,
    ComponentType? Failed,
    int Iterations,
    int Rounds);

/// <summary>
/// Iniciador del Contract Net: actua en nombre del usuario (presupuesto, caso de uso, lo que ya
/// tiene). Es PROACTIVO: tiene una meta (armado completo y compatible) y la persigue paso a paso
/// con el mismo orden, elegibilidad y reserva que <see cref="BuildPlanner"/>, pero sin elegir el
/// producto el mismo: licita cada paso entre los vendedores que el DF devuelve para ese tipo.
/// </summary>
public sealed class BuyerAgent : Agent
{
    public const string AgentName = "comprador";

    private readonly IReadOnlyList<ComponentSnapshot> _priceList;
    private readonly IReadOnlyDictionary<int, ComponentSnapshot> _specRegistry;
    private readonly IReadOnlyList<ComponentSnapshot> _owned;
    private readonly decimal _budget;
    private readonly BudgetProfile _plan;
    private readonly string? _preferredBrand;
    private readonly TimeSpan _replyBy;
    private readonly TaskCompletionSource<BuyerOutcome> _outcome = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public BuyerAgent(
        IReadOnlyList<ComponentSnapshot> priceList,
        IReadOnlyDictionary<int, ComponentSnapshot> specRegistry,
        IReadOnlyList<ComponentSnapshot> owned,
        decimal budget,
        BudgetProfile plan,
        string? preferredBrand,
        TimeSpan replyBy)
        : base(AgentName)
    {
        _priceList = priceList;
        _specRegistry = specRegistry;
        _owned = owned;
        _budget = budget;
        _plan = plan;
        _preferredBrand = string.IsNullOrWhiteSpace(preferredBrand) ? null : preferredBrand.Trim();
        _replyBy = replyBy;
    }

    public override string Kind => "buyer";

    public override IReadOnlyList<string> ComponentTypes =>
        BuildPlanner.OrderedSteps(_plan).Where(t => _plan.Allocation.TryGetValue(t, out var s) && s > 0).Select(t => t.ToString()).ToList();

    public Task<BuyerOutcome> Outcome => _outcome.Task;

    protected internal override async Task RunAsync(ChannelReader<AclMessage> inbox, CancellationToken ct)
    {
        try
        {
            _outcome.TrySetResult(await NegotiateAsync(inbox, ct));
        }
        catch (Exception ex)
        {
            _outcome.TrySetException(ex);
        }
    }

    private async Task<BuyerOutcome> NegotiateAsync(ChannelReader<AclMessage> inbox, CancellationToken ct)
    {
        var steps = BuildPlanner.OrderedSteps(_plan);
        var multiplier = new Dictionary<ComponentType, decimal>();
        var repaired = new HashSet<ComponentType>();
        var chosen = new Dictionary<ComponentType, ComponentSnapshot>();
        var reasons = new Dictionary<ComponentType, string>();
        var notes = new List<string>();
        ComponentType? failed = null;
        var iterations = 0;
        var rounds = 0;

        for (var iter = 0; iter <= BuildPlanner.MaxRepairIterations; iter++)
        {
            iterations = iter;
            chosen.Clear();
            reasons.Clear();
            failed = null;

            for (var i = 0; i < steps.Count; i++)
            {
                var step = steps[i];
                if (!BuildPlanner.IsEligible(step, _plan, _owned, chosen)) continue;

                var context = _owned.Concat(chosen.Values).ToList();
                var profile = CompatibilityProfile.From(context);
                var remaining = _budget - chosen.Values.Sum(c => c.Price);
                var target = _budget * _plan.Allocation[step] * (multiplier.TryGetValue(step, out var m) ? m : 1m);
                var reserve = steps.Skip(i + 1)
                    .Where(s => BuildPlanner.IsEligible(s, _plan, _owned, chosen))
                    .Sum(s => BuildPlanner.MinPrice(_priceList, s, profile));

                var buysGpu = _plan.Allocation.TryGetValue(ComponentType.Gpu, out var g) && g > 0;
                var needsIgpu = step == ComponentType.Cpu && !buysGpu && _owned.All(o => o.ComponentType != ComponentType.Gpu);

                var call = new CfpContent(
                    step.ToString(),
                    Math.Round(target, 2),
                    Math.Round(target * BuildPlanner.BandTolerance, 2),
                    Math.Round(remaining - reserve, 2),
                    Math.Round(remaining, 2),
                    context.Select(c => c.ProductId).ToList(),
                    _preferredBrand,
                    needsIgpu,
                    (int)_replyBy.TotalMilliseconds);

                rounds++;
                var deal = await RunContractNetAsync(inbox, $"cn-{iter + 1}-{step.ToString().ToLowerInvariant()}", call, ct);
                if (deal is null) { failed = step; break; }

                var d = deal.Value;
                chosen[step] = d.Product;
                reasons[step] = $"{profile.Explain(d.Product)} · lo gano {d.Seller} ({d.Tier}) entre {d.Proposals} propuesta(s)"
                    + (d.Timeouts > 0 ? $"; {d.Timeouts} vendedor(es) no contestaron a tiempo" : "");
            }

            if (failed is null) break;
            if (iter == BuildPlanner.MaxRepairIterations) break;

            var overspender = BuildPlanner.PickOverspender(_priceList, _owned, chosen, _plan, _budget, repaired);
            if (overspender is null) break;

            repaired.Add(overspender.Value);
            multiplier[overspender.Value] = (multiplier.TryGetValue(overspender.Value, out var prev) ? prev : 1m) * BuildPlanner.RepairFactor;
            notes.Add($"Baje de gama {SpecMapper.Label(overspender.Value)} para que entrara {SpecMapper.Label(failed.Value)}: se renegocia todo");
        }

        if (failed is not null)
            notes.Add($"Ningun vendedor ofrecio {SpecMapper.Label(failed.Value)} compatible dentro del presupuesto");

        // Lo que quedo en el buzon al terminar (propuestas tardias) tambien se contesta.
        while (inbox.TryRead(out var late)) RejectIfProposal(late, "Llego fuera de termino: la negociacion ya termino");

        return new BuyerOutcome(chosen, reasons, notes, failed, iterations, rounds);
    }

    private readonly record struct Deal(ComponentSnapshot Product, string Seller, string Tier, int Proposals, int Timeouts);

    /// <summary>
    /// Una ronda del protocolo para un paso: CFP → (propose | refuse | timeout) → accept a uno y
    /// reject al resto → inform-done del ganador. null si nadie propuso (se registra FAILURE).
    /// </summary>
    private async Task<Deal?> RunContractNetAsync(ChannelReader<AclMessage> inbox, string conversationId, CfpContent call, CancellationToken ct)
    {
        var participants = Platform.Df.Search(PcServices.Sell(call.ComponentType));
        var cfpId = $"{conversationId}/cfp";

        if (participants.Count == 0)
        {
            Platform.Send(Failure(conversationId, cfpId, [], call.ComponentType, "Ningun vendedor registrado en el DF ofrece este tipo", 0, 0, 0));
            return null;
        }

        var deadline = DateTimeOffset.UtcNow + _replyBy;
        Platform.Send(new AclMessage
        {
            Performative = Performative.Cfp,
            Sender = Name,
            Receivers = participants,
            ConversationId = conversationId,
            ReplyWith = cfpId,
            ReplyBy = deadline,
            Content = AclMessage.Encode(call),
        });

        var proposals = new List<(AclMessage Msg, ProposeContent Offer)>();
        var answered = new HashSet<string>(StringComparer.Ordinal);
        var refusals = 0;

        while (answered.Count < participants.Count)
        {
            var msg = await ReceiveAsync(inbox, deadline, ct);
            if (msg is null) break; // vencio el reply-by
            if (msg.ConversationId != conversationId || msg.InReplyTo != cfpId || !answered.Add(msg.Sender))
            {
                RejectIfProposal(msg, "Llego fuera de termino (despues del reply-by) o repetida");
                continue;
            }

            if (msg.Performative != Performative.Propose) { refusals++; continue; }

            if (msg.Decode<ProposeContent>() is { } offer && _specRegistry.ContainsKey(offer.ProductId) && offer.Price <= call.Remaining)
                proposals.Add((msg, offer));
            else
            {
                refusals++;
                RejectIfProposal(msg, "La propuesta no cumple el CFP (producto desconocido o fuera de presupuesto)");
            }
        }

        var timeouts = participants.Count - answered.Count;
        var winner = Choose(proposals, call);

        if (winner is null)
        {
            Platform.Send(Failure(conversationId, cfpId, participants, call.ComponentType,
                "Nadie propuso algo compatible que entre en el presupuesto", proposals.Count, refusals, timeouts));
            return null;
        }

        var w = winner.Value;
        var acceptId = $"{conversationId}/accept";
        // Primero el accept al ganador y despues los reject por nombre: el orden de esta fase no
        // depende de quien contesto primero.
        var ordered = proposals
            .OrderBy(p => ReferenceEquals(p.Msg, w.Msg) ? 0 : 1)
            .ThenBy(p => p.Msg.Sender, StringComparer.Ordinal);
        foreach (var (msg, offer) in ordered)
        {
            var isWinner = ReferenceEquals(msg, w.Msg);
            Platform.Send(new AclMessage
            {
                Performative = isWinner ? Performative.AcceptProposal : Performative.RejectProposal,
                Sender = Name,
                Receivers = [msg.Sender],
                ConversationId = conversationId,
                InReplyTo = msg.ReplyWith,
                ReplyWith = isWinner ? acceptId : null,
                Content = isWinner
                    ? AclMessage.Encode(new AcceptContent(offer.ProductId, offer.Price))
                    : AclMessage.Encode(new RejectContent(offer.ProductId, $"Elegi {w.Offer.Title} ({w.Offer.Price:0.00}) de {w.Msg.Sender}")),
            });
        }

        // El ganador confirma con inform-done (o failure si ya no tiene la oferta).
        var confirmBy = DateTimeOffset.UtcNow + _replyBy;
        while (true)
        {
            var msg = await ReceiveAsync(inbox, confirmBy, ct);
            if (msg is null) break;
            if (msg.ConversationId != conversationId || msg.InReplyTo != acceptId || msg.Sender != w.Msg.Sender)
            {
                RejectIfProposal(msg, "Llego fuera de termino (despues del reply-by)");
                continue;
            }
            if (msg.Performative != Performative.InformDone) break;

            return new Deal(_specRegistry[w.Offer.ProductId], w.Msg.Sender, w.Offer.Tier, proposals.Count, timeouts);
        }

        Platform.Send(Failure(conversationId, acceptId, [w.Msg.Sender], call.ComponentType,
            "El ganador no confirmo la reserva a tiempo", proposals.Count, refusals, timeouts));
        return null;
    }

    /// <summary>
    /// Toda propuesta recibe respuesta: las que llegan tarde (otra ronda, vencido el reply-by) o no
    /// cumplen el CFP se rechazan explicitamente, asi el vendedor no queda con una oferta colgada.
    /// </summary>
    private void RejectIfProposal(AclMessage msg, string reason)
    {
        if (msg.Performative != Performative.Propose) return;
        Platform.Send(msg.Reply(Name, Performative.RejectProposal,
            new RejectContent(msg.Decode<ProposeContent>()?.ProductId ?? 0, reason)));
    }

    /// <summary>
    /// Criterio de adjudicacion, el mismo de <see cref="BuildPlanner"/>: con marca preferida se mira
    /// primero lo de esa marca; en franja gana lo mas caro (mejor producto por esa plata); si nada
    /// esta en franja, lo mas barato que deja la reserva; despues lo mas barato que entra.
    /// Empates: por nombre de vendedor, asi la decision no depende del orden de llegada.
    /// </summary>
    private (AclMessage Msg, ProposeContent Offer)? Choose(List<(AclMessage Msg, ProposeContent Offer)> proposals, CfpContent call)
    {
        if (proposals.Count == 0) return null;

        var stable = proposals.OrderBy(p => p.Msg.Sender, StringComparer.Ordinal).ToList();
        var preferred = _preferredBrand is null
            ? stable
            : stable.Where(p => p.Offer.Brand.Contains(_preferredBrand, StringComparison.OrdinalIgnoreCase)).ToList();
        if (preferred.Count == 0) preferred = stable;

        var inBand = preferred.Where(p => p.Offer.InBand).OrderByDescending(p => p.Offer.Price).FirstOrDefault();
        if (inBand.Msg is not null) return inBand;

        var withReserve = preferred.Where(p => p.Offer.Price <= call.Affordable).OrderBy(p => p.Offer.Price).FirstOrDefault();
        if (withReserve.Msg is not null) return withReserve;

        var any = preferred.Where(p => p.Offer.Price <= call.Remaining).OrderBy(p => p.Offer.Price).FirstOrDefault();
        if (any.Msg is not null) return any;

        var fallback = stable.Where(p => p.Offer.Price <= call.Remaining).OrderBy(p => p.Offer.Price).FirstOrDefault();
        return fallback.Msg is null ? null : fallback;
    }

    private AclMessage Failure(string conversationId, string inReplyTo, IReadOnlyList<string> receivers,
        string type, string reason, int proposals, int refusals, int timeouts) => new()
    {
        Performative = Performative.Failure,
        Sender = Name,
        Receivers = receivers,
        ConversationId = conversationId,
        InReplyTo = inReplyTo,
        Content = AclMessage.Encode(new FailureContent(type, reason, proposals, refusals, timeouts)),
    };

    private static async Task<AclMessage?> ReceiveAsync(ChannelReader<AclMessage> inbox, DateTimeOffset deadline, CancellationToken ct)
    {
        var wait = deadline - DateTimeOffset.UtcNow;
        if (wait <= TimeSpan.Zero) return inbox.TryRead(out var late) ? late : null;

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(wait);
        try
        {
            return await inbox.ReadAsync(timeout.Token);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return null;
        }
        catch (ChannelClosedException)
        {
            return null;
        }
    }
}
