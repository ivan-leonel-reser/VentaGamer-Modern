using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;
using System.Globalization;
using VentaGamer.Application.Orders;
using VentaGamer.Domain.Enums;

namespace VentaGamer.Infrastructure.Orders;

public class OrderPdfGenerator
{
    static OrderPdfGenerator()
    {
        // Licencia Community (gratis para uso comercial bajo ciertos limites)
        QuestPDF.Settings.License = LicenseType.Community;
    }

    /// <summary>Los precios del catalogo estan en dolares: se rotula "US$" para no confundir con pesos.</summary>
    private static string Usd(decimal amount) => string.Create(CultureInfo.InvariantCulture, $"US$ {amount:N2}");

    private static string StatusLabel(OrderStatus status) => status switch
    {
        OrderStatus.Placed => "Confirmado",
        OrderStatus.Paid => "Pagado",
        OrderStatus.Shipped => "Enviado",
        OrderStatus.Delivered => "Entregado",
        OrderStatus.Cancelled => "Cancelado",
        _ => status.ToString(),
    };

    public byte[] Generate(OrderDto order)
    {
        var doc = Document.Create(c =>
        {
            c.Page(p =>
            {
                p.Size(PageSizes.A4);
                p.Margin(40);
                // QuestPDF >= 2026.9 no usa fuentes del sistema (y el contenedor no tiene): Lato viene
                // embebida en el paquete, asi el PDF sale igual en la Mac, en Docker y en CI.
                p.DefaultTextStyle(t => t.FontSize(11).FontFamily(Fonts.Lato));

                p.Header().Element(BuildHeader);
                p.Content().Element(e => BuildContent(e, order));
                p.Footer().AlignCenter().Text(t =>
                {
                    t.Span("VentaGamer - Comprobante generado automaticamente. ");
                    t.CurrentPageNumber();
                    t.Span(" / ");
                    t.TotalPages();
                });

                static void BuildHeader(QuestPDF.Infrastructure.IContainer c) =>
                    c.PaddingBottom(20)
                     .BorderBottom(1).BorderColor(Colors.Grey.Lighten2)
                     .Row(row =>
                     {
                         row.RelativeItem().Column(col =>
                         {
                             col.Item().Text("VentaGamer").FontSize(22).Bold().FontColor("#1e3a8a");
                             col.Item().Text("Tu tienda gaming").FontSize(10).FontColor(Colors.Grey.Darken1);
                         });
                         row.ConstantItem(150).AlignRight().Column(col =>
                         {
                             col.Item().AlignRight().Text("COMPROBANTE").FontSize(14).Bold();
                             col.Item().AlignRight().Text(DateTime.UtcNow.ToString("yyyy-MM-dd HH:mm 'UTC'")).FontSize(9);
                         });
                     });
            });
        });

        return doc.GeneratePdf();
    }

    private static void BuildContent(QuestPDF.Infrastructure.IContainer container, OrderDto order)
    {
        container.PaddingVertical(20).Column(col =>
        {
            col.Spacing(15);

            col.Item().Row(r =>
            {
                r.RelativeItem().Column(c =>
                {
                    c.Item().Text("Numero de orden").FontSize(9).FontColor(Colors.Grey.Darken1);
                    c.Item().Text(order.OrderNumber).Bold();
                });
                r.RelativeItem().Column(c =>
                {
                    c.Item().Text("Cliente").FontSize(9).FontColor(Colors.Grey.Darken1);
                    c.Item().Text(order.CustomerUsername).Bold();
                });
                r.RelativeItem().Column(c =>
                {
                    c.Item().Text("Fecha").FontSize(9).FontColor(Colors.Grey.Darken1);
                    c.Item().Text(order.PlacedAtUtc.ToString("yyyy-MM-dd HH:mm 'UTC'", CultureInfo.InvariantCulture)).Bold();
                });
                r.RelativeItem().Column(c =>
                {
                    c.Item().Text("Estado").FontSize(9).FontColor(Colors.Grey.Darken1);
                    c.Item().Text(StatusLabel(order.Status)).Bold();
                });
            });

            col.Item().Table(t =>
            {
                t.ColumnsDefinition(c =>
                {
                    c.RelativeColumn(5);
                    c.RelativeColumn(2);
                    c.RelativeColumn(2);
                    c.RelativeColumn(2);
                });

                t.Header(h =>
                {
                    h.Cell().Background("#1e3a8a").Padding(8).Text("Producto").FontColor(Colors.White).Bold();
                    h.Cell().Background("#1e3a8a").Padding(8).AlignRight().Text("P. Unitario").FontColor(Colors.White).Bold();
                    h.Cell().Background("#1e3a8a").Padding(8).AlignCenter().Text("Cant.").FontColor(Colors.White).Bold();
                    h.Cell().Background("#1e3a8a").Padding(8).AlignRight().Text("Subtotal").FontColor(Colors.White).Bold();
                });

                foreach (var item in order.Items)
                {
                    t.Cell().BorderBottom(0.5f).BorderColor(Colors.Grey.Lighten2).Padding(8).Text(item.ProductTitle);
                    t.Cell().BorderBottom(0.5f).BorderColor(Colors.Grey.Lighten2).Padding(8).AlignRight().Text(Usd(item.UnitPrice));
                    t.Cell().BorderBottom(0.5f).BorderColor(Colors.Grey.Lighten2).Padding(8).AlignCenter().Text(item.Quantity.ToString());
                    t.Cell().BorderBottom(0.5f).BorderColor(Colors.Grey.Lighten2).Padding(8).AlignRight().Text(Usd(item.LineTotal));
                }
            });

            col.Item().AlignRight().Column(c =>
            {
                c.Spacing(2);
                c.Item().Text(t =>
                {
                    t.Span("TOTAL: ").FontSize(13).Bold();
                    t.Span(Usd(order.Total)).FontSize(16).Bold().FontColor("#1e3a8a");
                });
                c.Item().Text($"{order.Items.Sum(i => i.Quantity)} producto(s)").FontSize(9).FontColor(Colors.Grey.Darken1);
            });
        });
    }
}
