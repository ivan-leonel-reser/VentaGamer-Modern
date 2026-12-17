using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using VentaGamer.Application.Notifications;
using VentaGamer.Domain.Entities;
using VentaGamer.Infrastructure.Messaging;
using VentaGamer.Infrastructure.Notifications;
using VentaGamer.Infrastructure.Persistence;

namespace VentaGamer.Infrastructure.Agents;

/// <summary>
/// Agente vigia (U6). Es un agente REACTIVO en la clasificacion de Nwana: no planifica, responde a
/// estimulos del entorno con reglas simples, y actua en nombre del usuario (le avisa lo que pidio
/// vigilar). En terminos AEIOU de Demazeau:
/// <list type="bullet">
/// <item><b>A</b>gente: esta clase; su estado interno es la memoria de cada WishlistItem
/// (LastSeenPrice, WasOutOfStock).</item>
/// <item><b>E</b>ntorno: el catalogo; lo percibe por los eventos <c>price.changed.v1</c> y
/// <c>stock.changed.v1</c> del outbox (no consulta en bucle).</item>
/// <item><b>I</b>nteracciones: con el usuario por avisos (bandeja + push en vivo).</item>
/// <item><b>O</b>rganizacion: uno de varios consumidores del bus de eventos, sin coordinacion
/// central; ver <c>docs/agentes-aeiou.md</c>.</item>
/// <item><b>U</b>suario: define las reglas (avisar baja de precio, vuelta de stock, precio objetivo).</item>
/// </list>
/// Reacciona a CAMBIOS: compara la percepcion con su memoria, asi que reprocesar un evento no
/// duplica avisos. Cada aviso explica por que salio.
/// </summary>
public sealed partial class WatcherAgent : IOutboxHandler
{
    private readonly AppDbContext _db;
    private readonly IRealtimeNotifier _realtime;
    private readonly ILogger<WatcherAgent> _log;

    public WatcherAgent(AppDbContext db, IRealtimeNotifier realtime, ILogger<WatcherAgent> log)
    {
        _db = db;
        _realtime = realtime;
        _log = log;
    }

    public string Name => "agente-vigia";

    public bool CanHandle(string type) => type is IntegrationEvents.PriceChanged or IntegrationEvents.StockChanged;

    public async Task HandleAsync(OutboxEnvelope message, CancellationToken ct)
    {
        var created = message.Type == IntegrationEvents.PriceChanged
            ? await OnPriceChangedAsync(message, ct)
            : await OnStockChangedAsync(message, ct);

        if (created.Count == 0) return;
        await _db.SaveChangesAsync(ct);
        LogDecisions(created.Count, message.Type);
        foreach (var n in created)
            await _realtime.NotificationCreatedAsync(n.UserId, NotificationService.ToDto(n), ct);
    }

    private async Task<List<Notification>> OnPriceChangedAsync(OutboxEnvelope message, CancellationToken ct)
    {
        var e = JsonSerializer.Deserialize<IntegrationEvents.PriceChangedV1>(message.Payload, IntegrationEvents.Json)!;
        var watchers = await _db.WishlistItems.Include(w => w.Product)
            .Where(w => w.ProductId == e.ProductId)
            .ToListAsync(ct);

        var created = new List<Notification>();
        foreach (var w in watchers)
        {
            var before = w.LastSeenPrice;
            if (!w.ObservePrice(e.NewPrice) || !w.Product.IsActive) continue;

            var pct = before > 0 ? (before - e.NewPrice) / before : 0;
            var reason = w.TargetPrice is { } target
                ? string.Create(CultureInfo.InvariantCulture, $"Llegó a tu precio objetivo de US$ {target:N2}.")
                : string.Create(CultureInfo.InvariantCulture, $"Bajó {Math.Round(pct * 100):0}% desde la última vez que lo viste.");
            created.Add(Notify(w, message.Id, "wishlist.price",
                $"Bajó de precio: {w.Product.Title}",
                string.Create(CultureInfo.InvariantCulture, $"Pasó de US$ {before:N2} a US$ {e.NewPrice:N2}. {reason}")));
        }
        // Aunque no se avise a nadie, la memoria (LastSeenPrice) cambio: se guarda igual.
        if (created.Count == 0 && watchers.Count > 0) await _db.SaveChangesAsync(ct);
        return created;
    }

    private async Task<List<Notification>> OnStockChangedAsync(OutboxEnvelope message, CancellationToken ct)
    {
        var e = JsonSerializer.Deserialize<IntegrationEvents.StockChangedV1>(message.Payload, IntegrationEvents.Json)!;
        var levels = e.Products.ToDictionary(p => p.ProductId, p => p.Stock);
        var ids = levels.Keys.ToList();
        var watchers = await _db.WishlistItems.Include(w => w.Product)
            .Where(w => ids.Contains(w.ProductId))
            .ToListAsync(ct);

        var created = new List<Notification>();
        foreach (var w in watchers)
        {
            if (!w.ObserveStock(levels[w.ProductId]) || !w.Product.IsActive) continue;
            created.Add(Notify(w, message.Id, "wishlist.stock",
                $"Volvió el stock: {w.Product.Title}",
                $"Hay {levels[w.ProductId]} unidad(es) disponibles. Lo seguías porque estaba agotado."));
        }
        if (created.Count == 0 && watchers.Count > 0) await _db.SaveChangesAsync(ct);
        return created;
    }

    private Notification Notify(WishlistItem w, Guid eventId, string kind, string title, string body)
    {
        var n = new Notification(w.UserId, kind, title, body, $"/product/{w.ProductId}", eventId);
        _db.Notifications.Add(n);
        return n;
    }

    [LoggerMessage(Level = LogLevel.Information, Message = "Agente vigia: {Count} aviso(s) por {EventType}")]
    private partial void LogDecisions(int count, string eventType);
}
