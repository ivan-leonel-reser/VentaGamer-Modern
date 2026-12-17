using System.Globalization;
using System.Text;
using VentaGamer.Domain.Common;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Domain.Entities;

public class Order : EntityBase
{
    /// <summary>Version vigente del formato del sello HMAC (ver <see cref="IntegrityPayload"/>).</summary>
    public const int CurrentHmacVersion = 2;

    /// <summary>Transiciones validas de la maquina de estados (U4).</summary>
    private static readonly Dictionary<OrderStatus, OrderStatus[]> Transitions = new()
    {
        [OrderStatus.Placed] = [OrderStatus.Paid, OrderStatus.Cancelled],
        [OrderStatus.Paid] = [OrderStatus.Shipped, OrderStatus.Cancelled],
        [OrderStatus.Shipped] = [OrderStatus.Delivered],
        [OrderStatus.Delivered] = [],
        [OrderStatus.Cancelled] = [],
    };

    public int UserId { get; private set; }
    public AppUser User { get; private set; } = default!;

    public DateTime PlacedAtUtc { get; private set; } = DateTime.UtcNow;
    public decimal Total { get; private set; }
    public string OrderNumber { get; private set; } = default!;

    public OrderStatus Status { get; private set; } = OrderStatus.Placed;

    /// <summary>
    /// A9: clave de idempotencia del checkout (header <c>Idempotency-Key</c>). Unica por usuario:
    /// repetir el POST con la misma clave devuelve este pedido en vez de crear otro.
    /// </summary>
    public string? IdempotencyKey { get; private set; }

    /// <summary>
    /// B3: sello HMAC-SHA256 (hex) de los campos criticos de la fila. Lo calcula la capa de
    /// infraestructura al persistir (la clave vive en configuracion, no en el dominio) y lo
    /// verifica el chequeo de integridad. Null = fila anterior al sellado o insertada fuera de la app.
    /// </summary>
    public string? RowHmac { get; private set; }

    /// <summary>Formato del payload sellado: 1 = cabecera sola (etapa 12), 2 = cabecera + items + estado.</summary>
    public int HmacVersion { get; private set; } = CurrentHmacVersion;

    /// <summary>Token de concurrencia optimista (rowversion). Se expone como ETag.</summary>
    public byte[] RowVersion { get; private set; } = [];

    public ICollection<OrderItem> Items { get; private set; } = new List<OrderItem>();
    public ICollection<OrderStatusChange> StatusHistory { get; private set; } = new List<OrderStatusChange>();

    private Order() { }

    public Order(int userId, IEnumerable<OrderItem> items, string? idempotencyKey = null)
    {
        UserId = userId;
        OrderNumber = $"VG-{DateTime.UtcNow:yyyyMMddHHmmss}-{Guid.NewGuid().ToString()[..6].ToUpperInvariant()}";
        IdempotencyKey = idempotencyKey;
        foreach (var i in items) Items.Add(i);
        if (Items.Count == 0) throw new ArgumentException("Un pedido necesita al menos un item");
        Total = Items.Sum(i => i.LineTotal);
        StatusHistory.Add(new OrderStatusChange(null, OrderStatus.Placed, userId, "Compra confirmada", PlacedAtUtc));
    }

    public IReadOnlyList<OrderStatus> AllowedNextStatuses => Transitions[Status];

    public bool CanTransitionTo(OrderStatus next) => Transitions[Status].Contains(next);

    /// <summary>
    /// Aplica una transicion valida y la registra en el historial. El sello HMAC queda viejo
    /// (cubre el estado): la infraestructura lo recalcula antes de guardar.
    /// </summary>
    public void TransitionTo(OrderStatus next, int? byUserId, string? note = null)
    {
        if (!CanTransitionTo(next))
            throw new InvalidOperationException($"No se puede pasar un pedido de {Status} a {next}");

        var now = DateTime.UtcNow;
        StatusHistory.Add(new OrderStatusChange(Status, next, byUserId, note, now));
        Status = next;
        UpdatedAtUtc = now;
    }

    /// <summary>
    /// Serializacion canonica de lo que se sella. Cultura invariante y formatos fijos para que el
    /// valor sea estable entre escritura y lectura. No incluye Id (identity, desconocido antes del INSERT).
    /// <para>
    /// v2 (A6): ademas de la cabecera cubre cada item (producto, cantidad, precio) y el estado. En v1
    /// se podia cambiar un OrderItem por SQL (otro precio, otra cantidad) y el chequeo daba OK.
    /// </para>
    /// </summary>
    public string IntegrityPayload() => IntegrityPayload(HmacVersion);

    public string IntegrityPayload(int version)
    {
        var header = string.Create(CultureInfo.InvariantCulture, $"{OrderNumber}|{UserId}|{Total:F2}|{PlacedAtUtc:O}");
        if (version <= 1) return header;

        var sb = new StringBuilder("v2|").Append(header).Append('|').Append(Status).Append('|');
        foreach (var i in Items.OrderBy(i => i.ProductId).ThenBy(i => i.UnitPrice))
            sb.Append(CultureInfo.InvariantCulture, $"{i.ProductId}:{i.Quantity}:{i.UnitPrice:F2};");
        return sb.ToString();
    }

    /// <summary>El total guardado coincide con la suma de los items (otra forma de detectar adulteracion).</summary>
    public bool TotalMatchesItems() => Items.Sum(i => i.LineTotal) == Total;

    public void SealIntegrity(string rowHmac, int version = CurrentHmacVersion)
    {
        if (string.IsNullOrWhiteSpace(rowHmac)) throw new ArgumentException("El sello HMAC no puede ser vacio", nameof(rowHmac));
        RowHmac = rowHmac;
        HmacVersion = version;
    }
}
