using System.ComponentModel.DataAnnotations;
using VentaGamer.Application.Compatibility;

namespace VentaGamer.Application.Products;

/// <param name="Spec">
/// Ficha tecnica cuando el producto ademas es un componente de PC; null para el resto
/// del catalogo. Va embebida para que el detalle y la card no necesiten un segundo request
/// (el endpoint dedicado /api/products/{id}/spec sigue existiendo).
/// </param>
public record ProductDto(
    int Id,
    string Title,
    string Category,
    decimal Price,
    int Stock,
    string? ImageUrl,
    bool IsActive,
    ProductSpecDto? Spec = null
);

// A3: sin data annotations el PUT/POST aceptaba precio negativo y titulo en blanco.
// Los atributos van al parametro del constructor primario: MVC rechaza el target [property:]
// no de los parametros posicionales del record.
public record ProductCreateRequest(
    [Required(ErrorMessage = "El titulo es obligatorio")]
    [StringLength(200, MinimumLength = 1, ErrorMessage = "El titulo debe tener entre 1 y 200 caracteres")]
    string Title,

    [Required(ErrorMessage = "La categoria es obligatoria")]
    [StringLength(80, MinimumLength = 1, ErrorMessage = "La categoria debe tener entre 1 y 80 caracteres")]
    string Category,

    [Range(0, 9999999.99, ErrorMessage = "El precio debe estar entre 0 y 9999999.99")]
    decimal Price,

    [Range(0, 1000000, ErrorMessage = "El stock debe estar entre 0 y 1000000")]
    int Stock,

    [StringLength(500, ErrorMessage = "La URL de imagen no puede superar 500 caracteres")]
    string? ImageUrl
);

public record ProductUpdateRequest(
    [Required(ErrorMessage = "El titulo es obligatorio")]
    [StringLength(200, MinimumLength = 1, ErrorMessage = "El titulo debe tener entre 1 y 200 caracteres")]
    string Title,

    [Required(ErrorMessage = "La categoria es obligatoria")]
    [StringLength(80, MinimumLength = 1, ErrorMessage = "La categoria debe tener entre 1 y 80 caracteres")]
    string Category,

    [Range(0, 9999999.99, ErrorMessage = "El precio debe estar entre 0 y 9999999.99")]
    decimal Price,

    [StringLength(500, ErrorMessage = "La URL de imagen no puede superar 500 caracteres")]
    string? ImageUrl
);

public record PaginatedResult<T>(
    IReadOnlyList<T> Items,
    int Page,
    int PageSize,
    int TotalItems,
    int TotalPages
);

public record BoughtTogetherItemDto(ProductDto Product, int SharedOrders, decimal Confidence);

/// <summary><c>BasedOnOrders</c> = pedidos que contienen el producto: con pocos, la señal es debil.</summary>
public record BoughtTogetherResult(int ProductId, int BasedOnOrders, IReadOnlyList<BoughtTogetherItemDto> Items);
