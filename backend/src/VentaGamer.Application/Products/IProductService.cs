namespace VentaGamer.Application.Products;

public interface IProductService
{
    Task<PaginatedResult<ProductDto>> GetPaginatedAsync(int page, int pageSize, string? search, string? category, CancellationToken ct = default);
    /// <summary>
    /// Hallazgo B-2 (seguridad): por defecto solo devuelve productos activos. Los desactivados
    /// (soft-delete) unicamente se exponen a quien tiene products.write.
    /// </summary>
    Task<ProductDto?> GetByIdAsync(int id, bool includeInactive = false, CancellationToken ct = default);
    Task<ProductDto> CreateAsync(ProductCreateRequest request, CancellationToken ct = default);
    Task<ProductDto> UpdateAsync(int id, ProductUpdateRequest request, CancellationToken ct = default);
    Task DeleteAsync(int id, CancellationToken ct = default);
    Task<IReadOnlyList<string>> GetCategoriesAsync(CancellationToken ct = default);
}

public class ProductNotFoundException : Exception
{
    public ProductNotFoundException(int id) : base($"Producto {id} no encontrado") { }
}
