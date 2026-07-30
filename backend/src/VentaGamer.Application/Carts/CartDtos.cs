using System.ComponentModel.DataAnnotations;
using VentaGamer.Domain.Entities;

namespace VentaGamer.Application.Carts;

public record CartDto(
    int Id,
    IReadOnlyList<CartItemDto> Items,
    decimal Total
);

public record CartItemDto(
    int CartItemId,
    int ProductId,
    string ProductTitle,
    string Category,
    string? ImageUrl,
    decimal UnitPrice,
    int Quantity,
    decimal LineTotal,
    // M1: false = el producto fue dado de baja del catalogo. El checkout lo rechaza.
    bool IsAvailable
);

// M2: sin [Range] el backend aceptaba quantity = int.MaxValue y la suma desbordaba a negativo.
// El tope sale de CartItem.MaxQuantity para no duplicar la regla del dominio.
public record AddItemRequest(
    [Range(1, int.MaxValue, ErrorMessage = "ProductId invalido")]
    int ProductId,

    [Range(1, CartItem.MaxQuantity, ErrorMessage = "La cantidad debe estar entre 1 y 1000")]
    int Quantity
);

public record UpdateItemRequest(
    [Range(1, CartItem.MaxQuantity, ErrorMessage = "La cantidad debe estar entre 1 y 1000")]
    int Quantity
);
