using VentaGamer.Application.Compatibility;
using VentaGamer.Domain.Enums;
using VentaGamer.Infrastructure.Compatibility;

namespace VentaGamer.Infrastructure.Agents.ContractNet;

/// <summary>Resultado de una sesion: lo contratado, el transcript completo y quienes participaron.</summary>
public sealed record NegotiationRun(
    BuyerOutcome Outcome,
    IReadOnlyList<AclMessage> Transcript,
    IReadOnlyList<Agent> Agents,
    TimeSpan Elapsed);

/// <summary>
/// Arma la sociedad de agentes de una sesion y la deja correr: un vendedor por marca (derivado del
/// catalogo), cada uno registrado en el DF con lo que vende, y el comprador del usuario. La
/// plataforma vive lo que dura el request: no queda estado entre negociaciones.
/// </summary>
public static class ContractNetNegotiation
{
    public static readonly TimeSpan DefaultReplyBy = TimeSpan.FromMilliseconds(300);

    /// <summary>Tipos que se licitan: los que arman una PC (monitor y perifericos no).</summary>
    private static readonly HashSet<ComponentType> BuildTypes =
    [
        ComponentType.Cpu, ComponentType.Motherboard, ComponentType.Ram, ComponentType.Gpu,
        ComponentType.Storage, ComponentType.PowerSupply, ComponentType.Case, ComponentType.Cooler,
    ];

    public static async Task<NegotiationRun> RunAsync(
        IReadOnlyList<ComponentSnapshot> catalog,
        IReadOnlyList<ComponentSnapshot> owned,
        decimal budget,
        BudgetProfile plan,
        string? preferredBrand,
        TimeSpan? replyBy = null,
        CancellationToken ct = default)
    {
        // Registro publico de fichas (entorno): lo que cualquier agente puede leer de un id.
        var registry = new Dictionary<int, ComponentSnapshot>();
        foreach (var s in catalog.Concat(owned)) registry.TryAdd(s.ProductId, s);

        await using var platform = new AgentPlatform(ct);

        var sellers = catalog
            .Where(p => BuildTypes.Contains(p.ComponentType))
            .GroupBy(p => p.Brand.Trim(), StringComparer.OrdinalIgnoreCase)
            .OrderBy(g => g.Key, StringComparer.Ordinal)
            .Select(g => new SellerAgent(g.Key, g.ToList(), registry))
            .ToList();

        foreach (var seller in sellers)
        {
            platform.Register(seller);
            platform.Df.Register(seller.Name, seller.ComponentTypes.Select(PcServices.Sell));
        }

        var buyer = new BuyerAgent(catalog, registry, owned, budget, plan, preferredBrand, replyBy ?? DefaultReplyBy);
        platform.Register(buyer);

        platform.Start();
        var outcome = await buyer.Outcome.WaitAsync(TimeSpan.FromSeconds(30), ct);

        return new NegotiationRun(outcome, platform.Transcript(), [buyer, .. sellers], platform.Elapsed);
    }
}
