using System.Runtime.Serialization;
using System.ServiceModel;

namespace VentaGamer.Api.Integration.Soap;

public static class B2BSoap
{
    /// <summary>Namespace XML del contrato. Un cambio incompatible es un v2, nunca una edicion.</summary>
    public const string Namespace = "urn:ventagamer:b2b:v1";
    public const string Path = "/soap/b2b";
}

/// <summary>
/// Contrato SOAP para socios B2B (unidad 3). El WSDL sale de <c>/soap/b2b?wsdl</c> y es el
/// contrato formal: el socio genera su proxy (svcutil, wsimport, zeep) sin leer codigo nuestro.
/// </summary>
[ServiceContract(Namespace = B2BSoap.Namespace, Name = "CatalogoB2B")]
public interface ICatalogoB2B
{
    /// <summary>Pagina del catalogo activo, opcionalmente filtrado por categoria.</summary>
    [OperationContract]
    Task<CatalogoPagina> ObtenerCatalogo(int pagina, int tamanio, string? categoria);

    /// <summary>Stock actual de cada id pedido (los inexistentes o inactivos vuelven con Existe=false).</summary>
    [OperationContract]
    Task<NivelStock[]> ConsultarStock(int[] productIds);

    /// <summary>Total y compatibilidad de un armado. Los ids repetidos cuentan como unidades.</summary>
    [OperationContract]
    Task<CotizacionArmado> CotizarArmado(int[] productIds);
}

[DataContract(Namespace = B2BSoap.Namespace, Name = "Producto")]
public sealed class ProductoB2B
{
    [DataMember(Order = 1)] public int Id { get; set; }
    [DataMember(Order = 2)] public string Titulo { get; set; } = "";
    [DataMember(Order = 3)] public string Categoria { get; set; } = "";
    [DataMember(Order = 4, EmitDefaultValue = false)] public string? Marca { get; set; }
    [DataMember(Order = 5)] public decimal Precio { get; set; }
    [DataMember(Order = 6)] public int Stock { get; set; }
}

[DataContract(Namespace = B2BSoap.Namespace, Name = "CatalogoPagina")]
public sealed class CatalogoPagina
{
    [DataMember(Order = 1)] public int Pagina { get; set; }
    [DataMember(Order = 2)] public int Tamanio { get; set; }
    [DataMember(Order = 3)] public int TotalItems { get; set; }
    [DataMember(Order = 4)] public int TotalPaginas { get; set; }
    [DataMember(Order = 5)] public List<ProductoB2B> Productos { get; set; } = [];
}

[DataContract(Namespace = B2BSoap.Namespace, Name = "NivelStock")]
public sealed class NivelStock
{
    [DataMember(Order = 1)] public int ProductoId { get; set; }
    [DataMember(Order = 2)] public bool Existe { get; set; }
    [DataMember(Order = 3)] public int Stock { get; set; }
}

[DataContract(Namespace = B2BSoap.Namespace, Name = "Violacion")]
public sealed class ViolacionB2B
{
    [DataMember(Order = 1)] public string Codigo { get; set; } = "";
    [DataMember(Order = 2)] public string Mensaje { get; set; } = "";
}

[DataContract(Namespace = B2BSoap.Namespace, Name = "CotizacionArmado")]
public sealed class CotizacionArmado
{
    [DataMember(Order = 1)] public decimal Total { get; set; }
    [DataMember(Order = 2)] public bool Compatible { get; set; }
    [DataMember(Order = 3)] public int Unidades { get; set; }
    [DataMember(Order = 4)] public List<ViolacionB2B> Violaciones { get; set; } = [];
    [DataMember(Order = 5)] public List<string> Faltantes { get; set; } = [];
    /// <summary>Ids sin ficha de componente o inexistentes: no entran ni al total ni a las reglas.</summary>
    [DataMember(Order = 6)] public List<int> IdsIgnorados { get; set; } = [];
    [DataMember(Order = 7)] public string Resumen { get; set; } = "";
}
