using VentaGamer.Domain.Entities;

namespace VentaGamer.UnitTests.Domain;

public class OrderStateMachineTests
{
    private static Order NewOrder() => new(7, [new OrderItem(1, "RTX 4060", 299.99m, 2)]);

    [Fact]
    public void Arranca_en_Placed_con_historial_y_total()
    {
        var o = NewOrder();
        Assert.Equal(OrderStatus.Placed, o.Status);
        Assert.Single(o.StatusHistory);
        Assert.Equal(599.98m, o.Total);
        Assert.True(o.TotalMatchesItems());
    }

    [Fact]
    public void Pedido_sin_items_no_se_puede_crear() =>
        Assert.Throws<ArgumentException>(() => new Order(1, []));

    [Theory]
    [InlineData(new[] { OrderStatus.Paid })]
    [InlineData(new[] { OrderStatus.Cancelled })]
    [InlineData(new[] { OrderStatus.Paid, OrderStatus.Shipped, OrderStatus.Delivered })]
    [InlineData(new[] { OrderStatus.Paid, OrderStatus.Cancelled })]
    public void Transiciones_validas(OrderStatus[] camino)
    {
        var o = NewOrder();
        foreach (var next in camino) o.TransitionTo(next, 1);
        Assert.Equal(camino[^1], o.Status);
        Assert.Equal(camino.Length + 1, o.StatusHistory.Count);
    }

    [Theory]
    [InlineData(new OrderStatus[0], OrderStatus.Shipped)]
    [InlineData(new OrderStatus[0], OrderStatus.Delivered)]
    [InlineData(new OrderStatus[0], OrderStatus.Placed)]
    [InlineData(new[] { OrderStatus.Paid, OrderStatus.Shipped }, OrderStatus.Cancelled)]
    [InlineData(new[] { OrderStatus.Paid, OrderStatus.Shipped, OrderStatus.Delivered }, OrderStatus.Cancelled)]
    [InlineData(new[] { OrderStatus.Cancelled }, OrderStatus.Paid)]
    public void Transiciones_invalidas_tiran_y_no_cambian_el_estado(OrderStatus[] previo, OrderStatus invalido)
    {
        var o = NewOrder();
        foreach (var next in previo) o.TransitionTo(next, 1);
        var antes = o.Status;

        Assert.False(o.CanTransitionTo(invalido));
        Assert.Throws<InvalidOperationException>(() => o.TransitionTo(invalido, 1));
        Assert.Equal(antes, o.Status);
    }

    [Fact]
    public void Estados_finales_no_permiten_nada()
    {
        var o = NewOrder();
        o.TransitionTo(OrderStatus.Cancelled, 1);
        Assert.Empty(o.AllowedNextStatuses);
    }

    [Fact]
    public void Payload_v2_cubre_el_estado_y_v1_no()
    {
        var o = NewOrder();
        var v1 = o.IntegrityPayload(1);
        var v2 = o.IntegrityPayload(2);
        o.TransitionTo(OrderStatus.Paid, 1);
        Assert.Equal(v1, o.IntegrityPayload(1));
        Assert.NotEqual(v2, o.IntegrityPayload(2));
    }
}

public class WishlistItemTests
{
    [Fact]
    public void Avisa_baja_de_precio_de_al_menos_1_por_ciento()
    {
        var w = new WishlistItem(1, 10, 100m, 5);
        Assert.False(w.ObservePrice(99.5m));  // 0,5%: no avisa
        Assert.Equal(99.5m, w.LastSeenPrice);  // pero actualiza la memoria
        Assert.True(w.ObservePrice(98m));      // ~1,5% respecto de 99,5
    }

    [Fact]
    public void No_avisa_si_sube_o_queda_igual()
    {
        var w = new WishlistItem(1, 10, 100m, 5);
        Assert.False(w.ObservePrice(100m));
        Assert.False(w.ObservePrice(120m));
        Assert.Equal(120m, w.LastSeenPrice);
    }

    [Fact]
    public void No_avisa_dos_veces_el_mismo_precio()
    {
        var w = new WishlistItem(1, 10, 100m, 5);
        Assert.True(w.ObservePrice(90m));
        Assert.False(w.ObservePrice(90m));
    }

    [Fact]
    public void Con_precio_objetivo_avisa_recien_al_alcanzarlo()
    {
        var w = new WishlistItem(1, 10, 100m, 5);
        w.Configure(notifyPriceDrop: true, notifyBackInStock: true, targetPrice: 80m);
        Assert.False(w.ObservePrice(90m));
        Assert.True(w.ObservePrice(80m));
        Assert.False(w.ObservePrice(80m));
    }

    [Fact]
    public void Precio_objetivo_invalido_tira() =>
        Assert.Throws<ArgumentOutOfRangeException>(() => new WishlistItem(1, 1, 10m, 1).Configure(true, true, 0m));

    [Fact]
    public void Aviso_de_precio_apagado_no_avisa()
    {
        var w = new WishlistItem(1, 10, 100m, 5);
        w.Configure(notifyPriceDrop: false, notifyBackInStock: true, targetPrice: null);
        Assert.False(w.ObservePrice(50m));
    }

    [Fact]
    public void Stock_avisa_solo_en_la_transicion_sin_stock_a_hay_stock()
    {
        var w = new WishlistItem(1, 10, 100m, 0);
        Assert.True(w.WasOutOfStock);
        Assert.True(w.ObserveStock(3));
        Assert.False(w.ObserveStock(5));  // ya tenia stock
        Assert.False(w.ObserveStock(0));  // se agoto: no avisa
        Assert.True(w.ObserveStock(1));   // volvio
    }

    [Fact]
    public void Arrancando_con_stock_no_avisa()
    {
        var w = new WishlistItem(1, 10, 100m, 4);
        Assert.False(w.ObserveStock(10));
    }

    [Fact]
    public void Aviso_de_stock_apagado_actualiza_memoria_pero_no_avisa()
    {
        var w = new WishlistItem(1, 10, 100m, 0);
        w.Configure(notifyPriceDrop: true, notifyBackInStock: false, targetPrice: null);
        Assert.False(w.ObserveStock(2));
        Assert.False(w.WasOutOfStock);
    }
}

public class SavedBuildTests
{
    [Fact]
    public void Agrupa_duplicados_y_descarta_invalidos()
    {
        var b = new SavedBuild(1, "  Mi PC  ", [(5, 1), (5, 2), (7, 1), (0, 3), (9, 0), (8, -1)]);

        Assert.Equal("Mi PC", b.Name);
        Assert.Equal(2, b.Items.Count);
        Assert.Equal(3, b.Items.Single(i => i.ProductId == 5).Quantity);
        Assert.Equal(1, b.Items.Single(i => i.ProductId == 7).Quantity);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void Nombre_vacio_tira(string nombre) =>
        Assert.Throws<ArgumentException>(() => new SavedBuild(1, nombre, [(1, 1)]));

    [Fact]
    public void Nombre_largo_se_recorta()
    {
        var b = new SavedBuild(1, new string('x', 200), [(1, 1)]);
        Assert.Equal(SavedBuild.NameMaxLength, b.Name.Length);
    }

    [Fact]
    public void Sin_componentes_validos_tira() =>
        Assert.Throws<ArgumentException>(() => new SavedBuild(1, "x", [(0, 1), (1, 0)]));

    [Fact]
    public void Tope_de_40_unidades()
    {
        _ = new SavedBuild(1, "justo", [(1, 20), (2, 20)]);
        Assert.Throws<ArgumentException>(() => new SavedBuild(1, "de mas", [(1, 20), (2, 20), (1, 1)]));
    }

    [Fact]
    public void ReplaceItems_reemplaza_todo()
    {
        var b = new SavedBuild(1, "x", [(1, 1), (2, 1)]);
        b.ReplaceItems([(3, 2)]);
        Assert.Equal(3, Assert.Single(b.Items).ProductId);
    }
}

public class OutboxMessageTests
{
    [Fact]
    public void Nuevo_queda_listo_para_despachar()
    {
        var m = new OutboxMessage("order.placed", "{}");
        Assert.NotEqual(Guid.Empty, m.Id);
        Assert.Equal(m.OccurredAtUtc, m.NextAttemptAtUtc);
        Assert.Equal(0, m.Attempts);
        Assert.Null(m.ProcessedAtUtc);
    }

    [Fact]
    public void Backoff_exponencial_y_corte_en_MaxAttempts()
    {
        var m = new OutboxMessage("x", "{}");
        var now = new DateTime(2026, 11, 27, 12, 0, 0, DateTimeKind.Utc);

        for (var i = 1; i < OutboxMessage.MaxAttempts; i++)
        {
            m.MarkFailed(now, "boom");
            Assert.Equal(i, m.Attempts);
            Assert.Equal(now.AddSeconds(Math.Pow(2, i)), m.NextAttemptAtUtc);
        }

        m.MarkFailed(now, "ultimo");
        Assert.Equal(OutboxMessage.MaxAttempts, m.Attempts);
        Assert.Null(m.NextAttemptAtUtc); // espera manual
        Assert.Equal("ultimo", m.LastError);
    }

    [Fact]
    public void Error_largo_se_trunca_a_500()
    {
        var m = new OutboxMessage("x", "{}");
        m.MarkFailed(DateTime.UtcNow, new string('e', 2000));
        Assert.Equal(500, m.LastError!.Length);
    }

    [Fact]
    public void Procesado_limpia_error_y_proximo_intento()
    {
        var m = new OutboxMessage("x", "{}");
        var now = DateTime.UtcNow;
        m.MarkFailed(now, "boom");
        m.MarkProcessed(now);
        Assert.Equal(now, m.ProcessedAtUtc);
        Assert.Null(m.NextAttemptAtUtc);
        Assert.Null(m.LastError);
    }
}

public class AiPendingActionTests
{
    [Fact]
    public void Nace_pendiente_y_vence_a_los_10_minutos()
    {
        var now = new DateTime(2026, 11, 27, 12, 0, 0, DateTimeKind.Utc);
        var a = new AiPendingAction(3, "cart.add", "{\"productId\":1}", "Agregar 1 RTX 4060", now);

        Assert.Equal(AiActionStatus.Pending, a.Status);
        Assert.Equal(now, a.CreatedAtUtc);
        Assert.Equal(now + TimeSpan.FromMinutes(10), a.ExpiresAtUtc);
        Assert.Null(a.ResolvedAtUtc);
        Assert.NotEqual(Guid.Empty, a.Id);
    }

    [Fact]
    public void Resumen_largo_se_recorta()
    {
        var a = new AiPendingAction(1, "k", "{}", new string('r', 1000), DateTime.UtcNow);
        Assert.Equal(AiPendingAction.SummaryMaxLength, a.Summary.Length);
    }

    [Fact]
    public void MarkFailed_guarda_codigo_y_resuelve()
    {
        var now = DateTime.UtcNow;
        var a = new AiPendingAction(1, "k", "{}", "s", now);
        a.MarkFailed("stock_insuficiente", now);
        Assert.Equal(AiActionStatus.Failed, a.Status);
        Assert.Equal("stock_insuficiente", a.FailureCode);
        Assert.Equal(now, a.ResolvedAtUtc);
    }
}

public class ProductTests
{
    [Fact]
    public void AdjustStock_no_desborda_int()
    {
        var p = new Product("x", "y", 1m, int.MaxValue - 1);
        Assert.Throws<ArgumentOutOfRangeException>(() => p.AdjustStock(10));
        Assert.Equal(int.MaxValue - 1, p.Stock);
        p.AdjustStock(1);
        Assert.Equal(int.MaxValue, p.Stock);
    }

    [Fact]
    public void AdjustStock_no_deja_stock_negativo()
    {
        var p = new Product("x", "y", 1m, 3);
        Assert.Throws<InvalidOperationException>(() => p.AdjustStock(-4));
        Assert.Equal(3, p.Stock);
        p.AdjustStock(-3);
        Assert.Equal(0, p.Stock);
    }

    [Fact]
    public void AdjustStock_con_int_MinValue_no_desborda()
    {
        var p = new Product("x", "y", 1m, 5);
        Assert.Throws<InvalidOperationException>(() => p.AdjustStock(int.MinValue));
    }

    [Theory]
    [InlineData("", "cat", 1)]
    [InlineData("t", " ", 1)]
    [InlineData("t", "cat", -0.01)]
    public void Validaciones_de_constructor_y_Update(string title, string category, double price)
    {
        Assert.Throws<ArgumentException>(() => new Product(title, category, (decimal)price));
        var ok = new Product("t", "c", 1m);
        Assert.Throws<ArgumentException>(() => ok.Update(title, category, (decimal)price, null));
    }
}
