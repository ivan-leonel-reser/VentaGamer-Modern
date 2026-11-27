namespace VentaGamer.Infrastructure.Agents.ContractNet;

// Ontologia "ventagamer-pc-v1": el vocabulario que comparten comprador y vendedores. Son los
// contenidos JSON de cada acto comunicativo; los tipos de componente viajan como el nombre del
// enum (Cpu, Gpu, ...) y los precios en la misma moneda del catalogo.

/// <summary>Servicio que publica un vendedor en el DF.</summary>
public static class PcServices
{
    public static string Sell(string componentType) => $"sell:{componentType}";
}

/// <summary>
/// CFP: "necesito un {ComponentType} para este armado". La franja es el objetivo del reparto
/// (<see cref="TargetPrice"/>, con 15% de tolerancia en <see cref="BandMax"/>); <see cref="Affordable"/>
/// es lo que se puede gastar dejando la reserva de los pasos que faltan.
/// </summary>
public sealed record CfpContent(
    string ComponentType,
    decimal TargetPrice,
    decimal BandMax,
    decimal Affordable,
    decimal Remaining,
    IReadOnlyList<int> ContextProductIds,
    string? PreferredBrand,
    bool RequiresIntegratedGraphics,
    int ReplyWithinMs);

/// <summary>Oferta de un vendedor. <see cref="Tier"/>: en-franja, fuera-de-franja o usa-reserva.</summary>
public sealed record ProposeContent(
    int ProductId,
    string Title,
    string Brand,
    string ComponentType,
    decimal Price,
    bool InBand,
    string Tier,
    string Reason);

public sealed record RefuseContent(string Reason);

public sealed record AcceptContent(int ProductId, decimal Price);

public sealed record RejectContent(int ProductId, string Reason);

public sealed record InformDoneContent(int ProductId, string Title, decimal Price, string Result);

public sealed record FailureContent(string ComponentType, string Reason, int Proposals, int Refusals, int Timeouts);

public sealed record NotUnderstoodContent(string Reason);

public static class Tiers
{
    public const string InBand = "en-franja";
    public const string OutOfBand = "fuera-de-franja";
    public const string UsesReserve = "usa-reserva";
}
