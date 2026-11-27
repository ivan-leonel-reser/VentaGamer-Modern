using VentaGamer.Infrastructure.Agents.ContractNet;

namespace VentaGamer.UnitTests.Agents;

/// <summary>
/// Sistema multiagente FIPA Contract Net (U6): los agentes corren de verdad (buzones con
/// Channels y un loop por agente). Se verifica el resultado (mismo armado que el greedy, porque
/// el comprador aplica la misma estrategia) y el protocolo: cada propuesta recibe exactamente un
/// accept o reject, cada accept termina en inform-done y los Seq son unicos y crecientes.
/// </summary>
public class ContractNetTests
{
    [Theory]
    [InlineData("gaming1080", 1200)]
    [InlineData("oficina", 800)]
    [InlineData("edicion", 1500)]
    public async Task La_negociacion_contrata_el_mismo_armado_que_el_greedy(string uso, int presupuesto)
    {
        var plan = BudgetProfiles.Resolve(uso);

        var run = await ContractNetNegotiation.RunAsync(Catalog.All, [], presupuesto, plan, preferredBrand: null,
            ct: TestContext.Current.CancellationToken);
        var greedy = BuildPlanner.Plan(Catalog.All, [], presupuesto, plan);

        Assert.Null(run.Outcome.Failed);
        Assert.Equal(
            greedy.Chosen.OrderBy(kv => kv.Key).Select(kv => (kv.Key, kv.Value.ProductId)),
            run.Outcome.Chosen.OrderBy(kv => kv.Key).Select(kv => (kv.Key, kv.Value.ProductId)));
        Assert.True(run.Outcome.Chosen.Values.Sum(c => c.Price) <= presupuesto);
    }

    [Fact]
    public async Task El_transcript_respeta_el_protocolo_contract_net()
    {
        var run = await ContractNetNegotiation.RunAsync(Catalog.All, [], 1200, BudgetProfiles.Resolve("gaming1080"),
            preferredBrand: null, ct: TestContext.Current.CancellationToken);
        var t = run.Transcript;

        Assert.All(t, m => Assert.Equal(AclMessage.ContractNetProtocol, m.Protocol));
        Assert.Equal(t.Count, t.Select(m => m.Seq).Distinct().Count());
        Assert.Equal(t.Select(m => m.Seq).Order(), t.Select(m => m.Seq));

        var proposals = t.Where(m => m.Performative == Performative.Propose).ToList();
        Assert.NotEmpty(proposals);
        foreach (var p in proposals)
        {
            // Exactamente una respuesta (accept o reject) dirigida a quien propuso.
            var answers = t.Where(m => m.InReplyTo == p.ReplyWith
                && m.Performative is Performative.AcceptProposal or Performative.RejectProposal).ToList();
            Assert.Single(answers);
            Assert.Contains(p.Sender, answers[0].Receivers);
        }

        // Una adjudicacion por conversacion y cada accept cerrado con inform-done del ganador.
        foreach (var accept in t.Where(m => m.Performative == Performative.AcceptProposal))
        {
            var done = t.SingleOrDefault(m => m.Performative == Performative.InformDone && m.InReplyTo == accept.ReplyWith);
            Assert.NotNull(done);
            Assert.Equal(accept.Receivers.Single(), done.Sender);
        }
        Assert.All(t.Where(m => m.Performative == Performative.AcceptProposal).GroupBy(m => m.ConversationId),
            g => Assert.Single(g));
    }

    [Fact]
    public async Task Hay_un_vendedor_por_marca_y_un_comprador()
    {
        var run = await ContractNetNegotiation.RunAsync(Catalog.All, [], 1200, BudgetProfiles.Resolve("gaming1080"),
            preferredBrand: null, ct: TestContext.Current.CancellationToken);

        Assert.Single(run.Agents, a => a.Kind == "buyer");
        var sellers = run.Agents.Where(a => a.Kind == "seller").Select(a => a.Name).ToList();
        Assert.Equal(sellers.Count, sellers.Distinct(StringComparer.OrdinalIgnoreCase).Count());
        Assert.True(sellers.Count >= 10, $"Se esperaban varias marcas, hubo {sellers.Count}");
    }
}
