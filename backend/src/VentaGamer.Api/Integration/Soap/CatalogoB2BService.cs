using System.Reflection;
using System.ServiceModel;
using Microsoft.EntityFrameworkCore;
using VentaGamer.Application.Abstractions;
using VentaGamer.Application.Common;
using VentaGamer.Application.Compatibility;
using VentaGamer.Application.Products;

namespace VentaGamer.Api.Integration.Soap;

/// <summary>
/// Implementacion del contrato B2B. Reusa los servicios de aplicacion (catalogo y motor de
/// compatibilidad); la autorizacion (<c>b2b.access</c>) la aplica el endpoint, no esta clase.
/// </summary>
public sealed class CatalogoB2BService : ICatalogoB2B
{
    private const int MaxIds = 100;

    private readonly IProductService _products;
    private readonly ICompatibilityService _compat;
    private readonly IAppDbContext _db;
    private readonly IHttpContextAccessor _http;

    public CatalogoB2BService(IProductService products, ICompatibilityService compat, IAppDbContext db, IHttpContextAccessor http)
    {
        _products = products;
        _compat = compat;
        _db = db;
        _http = http;
    }

    private CancellationToken Ct => _http.HttpContext?.RequestAborted ?? CancellationToken.None;

    public async Task<CatalogoPagina> ObtenerCatalogo(int pagina, int tamanio, string? categoria)
    {
        if (pagina < 1) throw Fault("pagina_invalida", "La pagina arranca en 1");
        if (tamanio is < 1 or > 100) throw Fault("tamanio_invalido", "El tamanio va de 1 a 100");

        var page = await _products.GetPaginatedAsync(pagina, tamanio, search: null,
            string.IsNullOrWhiteSpace(categoria) ? null : categoria.Trim(), Ct);

        return new CatalogoPagina
        {
            Pagina = page.Page,
            Tamanio = page.PageSize,
            TotalItems = page.TotalItems,
            TotalPaginas = page.TotalPages,
            Productos = page.Items.Select(p => new ProductoB2B
            {
                Id = p.Id,
                Titulo = p.Title,
                Categoria = p.Category,
                Marca = p.Spec?.Brand,
                Precio = p.Price,
                Stock = p.Stock,
            }).ToList(),
        };
    }

    public async Task<NivelStock[]> ConsultarStock(int[] productIds)
    {
        var ids = ValidateIds(productIds);
        var distinct = ids.Distinct().ToList();

        var stock = await _db.Products.AsNoTracking()
            .Where(p => distinct.Contains(p.Id) && p.IsActive)
            .Select(p => new { p.Id, p.Stock })
            .ToDictionaryAsync(p => p.Id, p => p.Stock, Ct);

        return distinct
            .Select(id => stock.TryGetValue(id, out var s)
                ? new NivelStock { ProductoId = id, Existe = true, Stock = s }
                : new NivelStock { ProductoId = id, Existe = false, Stock = 0 })
            .ToArray();
    }

    public async Task<CotizacionArmado> CotizarArmado(int[] productIds)
    {
        var ids = ValidateIds(productIds);

        BuildCheckResultDto result;
        try
        {
            result = await _compat.CheckAsync(ids, Ct);
        }
        catch (AppException ex)
        {
            // Los mensajes de AppException estan escritos para el cliente (son los mismos del
            // ProblemDetails de la API REST); nunca llevan datos internos.
            throw Fault(ex.Code, ex.Message);
        }

        var resolved = result.Items.Select(i => i.ProductId).ToHashSet();
        return new CotizacionArmado
        {
            Total = result.Total,
            Compatible = result.IsCompatible,
            Unidades = result.Items.Count,
            // Resumidas: con 2 unidades del mismo producto el motor reporta la misma regla dos
            // veces; al socio le alcanza con una linea por (codigo, mensaje).
            Violaciones = result.Violations
                .Select(v => (Codigo: v.Code, Mensaje: v.Message))
                .Concat(result.Conflicts.Select(c => (Codigo: "conflicto", Mensaje: c)))
                .Distinct()
                .Select(v => new ViolacionB2B { Codigo = v.Codigo, Mensaje = v.Mensaje })
                .ToList(),
            Faltantes = result.MissingTypes.ToList(),
            IdsIgnorados = ids.Where(id => !resolved.Contains(id)).Distinct().ToList(),
            Resumen = result.Summary,
        };
    }

    private static List<int> ValidateIds(int[]? productIds)
    {
        if (productIds is null || productIds.Length == 0)
            throw Fault("sin_productos", "Hay que mandar al menos un producto");
        if (productIds.Length > MaxIds)
            throw Fault("demasiados_productos", $"Se aceptan hasta {MaxIds} ids por llamada");
        if (productIds.Any(id => id <= 0))
            throw Fault("id_invalido", "Los ids tienen que ser positivos");
        return productIds.ToList();
    }

    private static FaultException Fault(string code, string message)
        => new(new FaultReason(message), new FaultCode(code, B2BSoap.Namespace), action: null);

    /// <summary>
    /// Transformador de excepciones de SoapCore: solo los <see cref="FaultException"/> que arma
    /// este servicio salen con su texto. Todo lo demas es un Fault generico, sin ex.Message ni
    /// stack (el detalle queda en el log del servidor).
    /// </summary>
    internal static string SafeFaultMessage(Exception ex)
    {
        while (ex is TargetInvocationException or AggregateException && ex.InnerException is not null)
            ex = ex.InnerException!;

        return ex switch
        {
            FaultException fault => fault.Message,
            System.Xml.XmlException or System.Runtime.Serialization.SerializationException
                => "El sobre SOAP no es valido para este contrato (ver /soap/b2b?wsdl).",
            _ => "Error interno del servicio B2B. Si persiste, contactá a soporte.",
        };
    }
}
