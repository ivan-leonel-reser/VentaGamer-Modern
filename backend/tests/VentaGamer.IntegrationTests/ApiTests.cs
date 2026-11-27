using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using VentaGamer.Application.Ai;

namespace VentaGamer.IntegrationTests;

/// <summary>
/// Punta a punta contra la API real y un SQL Server real. Todos comparten un contenedor
/// (coleccion), cada test usa su propio usuario para no pisarse el carrito.
/// </summary>
[Collection(ApiFixtureGroup.Name)]
public sealed class ApiTests(ApiFactory api)
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private static async Task<string?> ErrorCode(HttpResponseMessage res)
    {
        var body = await res.Content.ReadAsStringAsync();
        if (string.IsNullOrWhiteSpace(body)) return null;
        try
        {
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.TryGetProperty("error", out var e) ? e.GetString() : null;
        }
        catch (JsonException) { return null; }
    }

    private static async Task<int> OrderId(HttpResponseMessage res)
    {
        using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
        return doc.RootElement.GetProperty("id").GetInt32();
    }

    private static async Task AddToCartAsync(HttpClient client, int productId, int quantity = 1)
    {
        var res = await client.PostAsJsonAsync("/api/cart/items", new { productId, quantity }, Ct);
        Assert.True(res.IsSuccessStatusCode, $"add item: {(int)res.StatusCode} {await res.Content.ReadAsStringAsync(Ct)}");
    }

    private async Task<int> PlaceOrderAsync(HttpClient client)
    {
        await AddToCartAsync(client, await api.ProductWithStockAsync());
        var res = await client.PostAsync("/api/orders/checkout", null, Ct);
        Assert.True(res.StatusCode == HttpStatusCode.Created, $"checkout: {(int)res.StatusCode} {await res.Content.ReadAsStringAsync(Ct)}");
        return await OrderId(res);
    }

    [Theory]
    [InlineData("GET", "/api/cart")]
    [InlineData("POST", "/api/cart/items")]
    [InlineData("POST", "/api/orders/checkout")]
    [InlineData("GET", "/api/orders/mine")]
    [InlineData("GET", "/api/auth/me")]
    [InlineData("GET", "/api/ai/actions")]
    public async Task Endpoints_protegidos_sin_token_dan_401(string method, string url)
    {
        api.SkipIfNoDocker();
        var res = await api.CreateClient().SendAsync(new HttpRequestMessage(new HttpMethod(method), url), Ct);
        Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
    }

    [Fact]
    public async Task Alta_publica_da_token_con_rol_User_y_el_sexto_intento_por_minuto_da_429()
    {
        api.SkipIfNoDocker();
        var anon = api.CreateClient();

        // Unico test que usa /api/auth/register por HTTP (limite "auth": 5 por minuto y ruta).
        for (var i = 0; i < 5; i++)
        {
            var res = await anon.PostAsJsonAsync("/api/auth/register",
                new { username = ApiFactory.NewUsername("alta"), password = ApiFactory.TestPassword, roleName = "Admin" }, Ct);
            Assert.True(res.StatusCode == HttpStatusCode.Created, $"alta {i + 1}: {(int)res.StatusCode} {await ErrorCode(res)}");
            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync(Ct));
            Assert.False(string.IsNullOrEmpty(doc.RootElement.GetProperty("accessToken").GetString()));
            // El alta publica ignora cualquier rol que mande el cliente (C-1).
            Assert.Equal("User", doc.RootElement.GetProperty("user").GetProperty("roleName").GetString());
        }

        var sexto = await anon.PostAsJsonAsync("/api/auth/register",
            new { username = ApiFactory.NewUsername("alta"), password = ApiFactory.TestPassword }, Ct);
        Assert.Equal(HttpStatusCode.TooManyRequests, sexto.StatusCode);
        Assert.Equal("demasiadas_solicitudes", await ErrorCode(sexto));
    }

    [Fact]
    public async Task Seis_POST_concurrentes_al_carrito_suman_cantidad_6()
    {
        api.SkipIfNoDocker();
        var (client, _) = await api.RegisterAsync("carrito");
        var productId = await api.ProductWithStockAsync();

        var responses = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ =>
            client.PostAsJsonAsync("/api/cart/items", new { productId, quantity = 1 }, Ct)));

        var statuses = string.Join(",", responses.Select(r => (int)r.StatusCode));
        Assert.True(responses.All(r => r.IsSuccessStatusCode), $"respuestas: {statuses}");

        using var doc = JsonDocument.Parse(await client.GetStringAsync("/api/cart", Ct));
        var items = doc.RootElement.GetProperty("items").EnumerateArray()
            .Where(i => i.GetProperty("productId").GetInt32() == productId).ToList();
        Assert.Single(items);
        Assert.Equal(6, items[0].GetProperty("quantity").GetInt32());
    }

    [Fact]
    public async Task Tres_checkouts_concurrentes_crean_un_solo_pedido()
    {
        api.SkipIfNoDocker();
        var (client, _) = await api.RegisterAsync("checkout");
        await AddToCartAsync(client, await api.ProductWithStockAsync());

        var responses = await Task.WhenAll(Enumerable.Range(0, 3).Select(_ =>
            client.PostAsync("/api/orders/checkout", null, Ct)));

        var detalle = string.Join(" | ", await Task.WhenAll(responses.Select(async r =>
            $"{(int)r.StatusCode} {(r.Headers.Contains("Idempotent-Replayed") ? "replay " : "")}{await ErrorCode(r)}")));

        var created = responses.Where(r => r.StatusCode == HttpStatusCode.Created && !r.Headers.Contains("Idempotent-Replayed")).ToList();
        Assert.True(created.Count == 1, $"se esperaba exactamente un 201 nuevo: {detalle}");
        var orderId = await OrderId(created[0]);

        foreach (var r in responses.Except(created))
        {
            if (r.StatusCode == HttpStatusCode.Created)
            {
                Assert.Equal(orderId, await OrderId(r)); // replay: el mismo pedido
                continue;
            }
            Assert.True(r.StatusCode is HttpStatusCode.Conflict or HttpStatusCode.BadRequest, detalle);
            Assert.Contains(await ErrorCode(r), new[] { "checkout_en_curso", "carrito_vacio" });
        }

        using var mine = JsonDocument.Parse(await client.GetStringAsync("/api/orders/mine", Ct));
        Assert.Equal(1, mine.RootElement.GetArrayLength());
    }

    [Fact]
    public async Task Idempotency_Key_repetida_devuelve_el_mismo_pedido()
    {
        api.SkipIfNoDocker();
        var (client, _) = await api.RegisterAsync("idem");
        await AddToCartAsync(client, await api.ProductWithStockAsync());
        var key = "it-" + Guid.NewGuid().ToString("N");

        HttpRequestMessage Checkout()
        {
            var req = new HttpRequestMessage(HttpMethod.Post, "/api/orders/checkout");
            req.Headers.Add("Idempotency-Key", key);
            return req;
        }

        var first = await client.SendAsync(Checkout(), Ct);
        Assert.Equal(HttpStatusCode.Created, first.StatusCode);
        Assert.False(first.Headers.Contains("Idempotent-Replayed"));

        var second = await client.SendAsync(Checkout(), Ct);
        Assert.True(second.IsSuccessStatusCode, $"replay: {(int)second.StatusCode} {await ErrorCode(second)}");
        Assert.True(second.Headers.TryGetValues("Idempotent-Replayed", out var v) && v.Single() == "true");
        Assert.Equal(await OrderId(first), await OrderId(second));
    }

    [Fact]
    public async Task Dueno_no_puede_marcar_su_pedido_como_pagado()
    {
        api.SkipIfNoDocker();
        var (client, _) = await api.RegisterAsync("dueno");
        var orderId = await PlaceOrderAsync(client);

        var res = await client.PatchAsJsonAsync($"/api/orders/{orderId}/status", new { status = "Paid" }, Ct);

        Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
    }

    [Fact]
    public async Task PATCH_de_estado_con_If_Match_viejo_da_412()
    {
        api.SkipIfNoDocker();
        var (owner, _) = await api.RegisterAsync("etag");
        var orderId = await PlaceOrderAsync(owner);
        var admin = await api.LoginAdminAsync();

        var get = await admin.GetAsync($"/api/orders/{orderId}", Ct);
        Assert.Equal(HttpStatusCode.OK, get.StatusCode);
        var etagViejo = get.Headers.ETag!.ToString();

        var paid = new HttpRequestMessage(HttpMethod.Patch, $"/api/orders/{orderId}/status") { Content = JsonContent.Create(new { status = "Paid" }) };
        paid.Headers.TryAddWithoutValidation("If-Match", etagViejo);
        var ok = await admin.SendAsync(paid, Ct);
        Assert.True(ok.StatusCode == HttpStatusCode.OK, $"Placed->Paid: {(int)ok.StatusCode} {await ErrorCode(ok)}");
        Assert.NotEqual(etagViejo, ok.Headers.ETag!.ToString());

        var shipped = new HttpRequestMessage(HttpMethod.Patch, $"/api/orders/{orderId}/status") { Content = JsonContent.Create(new { status = "Shipped" }) };
        shipped.Headers.TryAddWithoutValidation("If-Match", etagViejo);
        var stale = await admin.SendAsync(shipped, Ct);

        Assert.Equal(HttpStatusCode.PreconditionFailed, stale.StatusCode);
    }

    [Fact]
    public async Task Confirmar_dos_veces_una_propuesta_de_IA_da_200_y_409()
    {
        api.SkipIfNoDocker();
        var (client, auth) = await api.RegisterAsync("ia");
        var productId = await api.ProductWithStockAsync();

        AiActionDto propuesta;
        using (var scope = api.Services.CreateScope())
        {
            var ai = scope.ServiceProvider.GetRequiredService<IAiActionService>();
            propuesta = await ai.ProposeAddToCartAsync(auth.User.Id, productId, 2, Ct);
        }

        var first = await client.PostAsync($"/api/ai/actions/{propuesta.Id}/confirm", null, Ct);
        Assert.True(first.StatusCode == HttpStatusCode.OK, $"confirmar: {(int)first.StatusCode} {await ErrorCode(first)}");

        var second = await client.PostAsync($"/api/ai/actions/{propuesta.Id}/confirm", null, Ct);
        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
        Assert.Equal("accion_no_pendiente", await ErrorCode(second));

        // Y la accion se ejecuto una sola vez: 2 unidades, no 4.
        using var cart = JsonDocument.Parse(await client.GetStringAsync("/api/cart", Ct));
        var item = cart.RootElement.GetProperty("items").EnumerateArray().Single(i => i.GetProperty("productId").GetInt32() == productId);
        Assert.Equal(2, item.GetProperty("quantity").GetInt32());
    }
}
