using VentaGamer.Domain.Enums;

namespace VentaGamer.Domain.Entities;

/// <summary>Historial de transiciones de un pedido: quien, cuando, de que estado a cual y por que.</summary>
public class OrderStatusChange
{
    public int Id { get; private set; }
    public int OrderId { get; private set; }
    public OrderStatus? FromStatus { get; private set; }
    public OrderStatus ToStatus { get; private set; }
    public DateTime ChangedAtUtc { get; private set; }
    public int? ChangedByUserId { get; private set; }
    public string? Note { get; private set; }

    private OrderStatusChange() { }

    internal OrderStatusChange(OrderStatus? from, OrderStatus to, int? byUserId, string? note, DateTime atUtc)
    {
        FromStatus = from;
        ToStatus = to;
        ChangedByUserId = byUserId;
        Note = string.IsNullOrWhiteSpace(note) ? null : note.Trim()[..Math.Min(note.Trim().Length, 300)];
        ChangedAtUtc = atUtc;
    }
}
