using System.Globalization;
using VentaGamer.Domain.Common;

namespace VentaGamer.Domain.Entities;

public class Order : EntityBase
{
    public int UserId { get; private set; }
    public AppUser User { get; private set; } = default!;

    public DateTime PlacedAtUtc { get; private set; } = DateTime.UtcNow;
    public decimal Total { get; private set; }
    public string OrderNumber { get; private set; } = default!;

    /// <summary>
    /// B3: sello HMAC-SHA256 (hex) de los campos criticos de la fila. Lo calcula la capa de
    /// infraestructura al persistir (la clave vive en configuracion, no en el dominio) y lo
    /// verifica el chequeo de integridad. Null = fila anterior al sellado o insertada fuera de la app.
    /// </summary>
    public string? RowHmac { get; private set; }

    public ICollection<OrderItem> Items { get; private set; } = new List<OrderItem>();

    private Order() { }

    public Order(int userId, IEnumerable<OrderItem> items)
    {
        UserId = userId;
        OrderNumber = $"VG-{DateTime.UtcNow:yyyyMMddHHmmss}-{Guid.NewGuid().ToString()[..6].ToUpper()}";
        foreach (var i in items) Items.Add(i);
        Total = Items.Sum(i => i.LineTotal);
    }

    /// <summary>
    /// Serializacion canonica de los campos criticos sobre la que se calcula el HMAC.
    /// No incluye Id (identity, desconocido antes del INSERT): OrderNumber es la clave alternativa unica.
    /// Cultura invariante y formatos fijos para que el valor sea estable entre escritura y lectura.
    /// </summary>
    public string IntegrityPayload() => string.Create(
        CultureInfo.InvariantCulture,
        $"{OrderNumber}|{UserId}|{Total:F2}|{PlacedAtUtc:O}");

    public void SealIntegrity(string rowHmac)
    {
        if (string.IsNullOrWhiteSpace(rowHmac)) throw new ArgumentException("El sello HMAC no puede ser vacio", nameof(rowHmac));
        RowHmac = rowHmac;
    }
}
