using System.ComponentModel.DataAnnotations;
using VentaGamer.Application.Carts;
using VentaGamer.Application.Common;
using VentaGamer.Application.Compatibility;

namespace VentaGamer.Application.Wishlist;

public record WishlistItemDto(
    int ProductId, string Title, string Category, string? ImageUrl, decimal Price, int Stock, bool IsActive,
    bool NotifyPriceDrop, bool NotifyBackInStock, decimal? TargetPrice, DateTime AddedAtUtc);

public record UpsertWishlistRequest(
    bool NotifyPriceDrop = true,
    bool NotifyBackInStock = true,
    [Range(0.01, 100000000, ErrorMessage = "El precio objetivo tiene que ser mayor a 0")] decimal? TargetPrice = null);

public interface IWishlistService
{
    Task<IReadOnlyList<WishlistItemDto>> GetAsync(int userId, CancellationToken ct = default);

    /// <summary>Agrega o reconfigura (idempotente: PUT). Devuelve el item y si fue alta.</summary>
    Task<(WishlistItemDto Item, bool Created)> UpsertAsync(int userId, int productId, UpsertWishlistRequest request, CancellationToken ct = default);

    Task RemoveAsync(int userId, int productId, CancellationToken ct = default);
}

// ---------- Armados guardados ----------

public record SavedBuildItemDto(int ProductId, string Title, string Category, decimal UnitPrice, int Quantity, decimal LineTotal, bool IsAvailable);

public record SavedBuildSummaryDto(int Id, string Name, int Units, decimal Total, DateTime UpdatedAtUtc);

public record SavedBuildDto(int Id, string Name, DateTime CreatedAtUtc, DateTime UpdatedAtUtc,
    IReadOnlyList<SavedBuildItemDto> Items, decimal Total, BuildCheckResultDto? Check);

public record SavedBuildItemRequest(
    [Range(1, int.MaxValue, ErrorMessage = "ProductId invalido")] int ProductId,
    [Range(1, 10, ErrorMessage = "Entre 1 y 10 unidades por componente")] int Quantity = 1);

public record SaveBuildRequest(
    [Required(ErrorMessage = "Ponele un nombre al armado"), StringLength(80, MinimumLength = 1)] string Name,
    [Required, MinLength(1, ErrorMessage = "El armado no tiene componentes"), MaxLength(40)] List<SavedBuildItemRequest> Items);

public record BuildToCartResult(CartDto Cart, IReadOnlyList<int> Added, IReadOnlyList<BuildToCartFailure> Failed);

public record BuildToCartFailure(int ProductId, string Error, string Message);

public interface ISavedBuildService
{
    Task<IReadOnlyList<SavedBuildSummaryDto>> ListAsync(int userId, CancellationToken ct = default);
    Task<SavedBuildDto> GetAsync(int userId, int buildId, CancellationToken ct = default);
    Task<SavedBuildDto> CreateAsync(int userId, SaveBuildRequest request, CancellationToken ct = default);
    Task<SavedBuildDto> UpdateAsync(int userId, int buildId, SaveBuildRequest request, CancellationToken ct = default);
    Task DeleteAsync(int userId, int buildId, CancellationToken ct = default);

    /// <summary>Pasa el armado al carrito. Exito parcial: lo que no entra se informa, no corta el resto.</summary>
    Task<BuildToCartResult> AddToCartAsync(int userId, int buildId, CancellationToken ct = default);
}

public class SavedBuildNotFoundException : AppException
{
    public SavedBuildNotFoundException(int id)
        : base("armado_no_encontrado", ProblemKind.NotFound, $"El armado {id} no existe") { }
}

public class WishlistProductNotFoundException : AppException
{
    public WishlistProductNotFoundException(int productId)
        : base("producto_no_encontrado", ProblemKind.NotFound, $"El producto {productId} no existe") { }
}

public class TooManySavedBuildsException : AppException
{
    public TooManySavedBuildsException(int max)
        : base("demasiados_armados", ProblemKind.Conflict, $"Podes guardar hasta {max} armados: borra alguno para guardar otro") { }
}
