using VentaGamer.Application.Common;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Application.Compatibility;

/// <summary>
/// Motor unico de compatibilidad. Lo consumen el carrito, la pantalla /build y las tools
/// del chatbot: nadie reimplementa reglas por su cuenta.
/// </summary>
public interface ICompatibilityService
{
    /// <summary>Veredicto de una build: reglas violadas, advertencias, faltantes y consumo.</summary>
    Task<BuildCheckResultDto> CheckAsync(IReadOnlyList<int> productIds, CancellationToken ct = default);

    /// <summary>
    /// Productos de <paramref name="type"/> que satisfacen TODAS las restricciones acumuladas
    /// por <paramref name="contextProductIds"/>, cada uno con sus avisos de holgura y el motivo.
    /// </summary>
    Task<IReadOnlyList<CandidateDto>> GetCandidatesAsync(
        ComponentType type,
        IReadOnlyList<int> contextProductIds,
        decimal? maxPrice = null,
        int take = 60,
        CancellationToken ct = default);

    /// <summary>Sugerencias para completar la build tras agregar <paramref name="productId"/>.</summary>
    Task<RecommendationsResultDto> GetRecommendationsAsync(
        int productId,
        IReadOnlyList<int> cartProductIds,
        decimal? budget = null,
        CancellationToken ct = default);

    /// <summary>Arma una build completa dentro del presupuesto (greedy con reparacion).</summary>
    Task<BuildResultDto> BuildAsync(
        decimal budget,
        string useCase,
        IReadOnlyList<int> ownedProductIds,
        string? preferredBrand = null,
        CancellationToken ct = default);

    /// <summary>
    /// Optimizador exacto (branch and bound en paralelo): las <paramref name="top"/> mejores builds,
    /// comparadas con lo que da el greedy de <see cref="BuildAsync"/>.
    /// </summary>
    Task<OptimizeResultDto> OptimizeAsync(
        decimal budget,
        string useCase,
        IReadOnlyList<int> ownedProductIds,
        int top = 3,
        bool parallel = true,
        CancellationToken ct = default);

    /// <summary>
    /// Sistema multiagente (U6): un comprador licita cada paso del armado entre vendedores por
    /// marca con FIPA Contract Net. Devuelve el armado y el transcript ACL completo.
    /// </summary>
    Task<NegotiationResultDto> NegotiateAsync(
        decimal budget,
        string useCase,
        IReadOnlyList<int> ownedProductIds,
        string? preferredBrand = null,
        CancellationToken ct = default);

    /// <summary>Ficha tecnica de un producto. null si no existe o no es un componente.</summary>
    Task<ProductSpecDto?> GetSpecAsync(int productId, CancellationToken ct = default);

    /// <summary>Casos de uso soportados por <see cref="BuildAsync"/>.</summary>
    IReadOnlyList<string> SupportedUseCases { get; }
}

/// <summary>
/// Traduce lo que el usuario escribe en lenguaje natural ("tengo un ryzen 5 5600")
/// a productos del catalogo. Separado del motor: es busqueda, no reglas.
/// </summary>
public interface IComponentResolver
{
    Task<ComponentMatchDto> ResolveAsync(string text, CancellationToken ct = default);

    Task<IReadOnlyList<ComponentMatchDto>> ResolveManyAsync(
        IEnumerable<string> texts, CancellationToken ct = default);
}

public class CompatibilityProductNotFoundException : AppException
{
    public CompatibilityProductNotFoundException(int id)
        : base("producto_no_encontrado", ProblemKind.NotFound, $"No existe un producto con id {id} en el catalogo") { }
}

public class OptimizerBusyException : AppException
{
    public OptimizerBusyException()
        : base("optimizador_ocupado", ProblemKind.ServiceUnavailable, "El optimizador esta ocupado: proba de nuevo en unos segundos") { }
}
