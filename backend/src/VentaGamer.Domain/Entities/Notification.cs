namespace VentaGamer.Domain.Entities;

/// <summary>
/// Aviso para un usuario (U6: el sistema le habla al usuario cuando pasa algo que le importa:
/// su pedido cambio de estado, bajo el precio de algo que sigue, volvio el stock).
/// <see cref="SourceEventId"/> es el id del evento del outbox que lo genero: con el indice unico,
/// reprocesar el mismo evento no duplica el aviso (entrega "al menos una vez" + consumidor idempotente).
/// </summary>
public class Notification
{
    public const int TitleMaxLength = 120;
    public const int BodyMaxLength = 500;
    public const int LinkMaxLength = 200;

    public int Id { get; private set; }
    public int UserId { get; private set; }
    public string Kind { get; private set; } = default!;
    public string Title { get; private set; } = default!;
    public string Body { get; private set; } = default!;
    public string? Link { get; private set; }
    public DateTime CreatedAtUtc { get; private set; }
    public DateTime? ReadAtUtc { get; private set; }
    public Guid? SourceEventId { get; private set; }

    private Notification() { }

    public Notification(int userId, string kind, string title, string body, string? link = null, Guid? sourceEventId = null)
    {
        UserId = userId;
        Kind = kind;
        Title = Truncate(title, TitleMaxLength);
        Body = Truncate(body, BodyMaxLength);
        Link = link is null ? null : Truncate(link, LinkMaxLength);
        SourceEventId = sourceEventId;
        CreatedAtUtc = DateTime.UtcNow;
    }

    public void MarkRead(DateTime nowUtc) => ReadAtUtc ??= nowUtc;

    private static string Truncate(string value, int max) => value.Length > max ? value[..max] : value;
}
