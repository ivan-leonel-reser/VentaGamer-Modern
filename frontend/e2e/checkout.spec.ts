import { expect, test } from "@playwright/test";
import { login, mockApi, PRODUCTS } from "./mockApi";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test.describe("compra completa", () => {
  test("login → catalogo → agregar → checkout con Idempotency-Key y un solo POST ante doble click", async ({ page }) => {
    const state = await mockApi(page);
    const product = PRODUCTS[0];

    await login(page);
    await expect(page).toHaveURL(/\/$/);

    // Catalogo: agregar al carrito.
    const add = page.getByRole("button", { name: `Agregar ${product.title} al carrito` });
    await expect(add).toBeVisible();
    await add.click();
    await expect.poll(() => state.cart.length).toBe(1);

    // Recarga completa: el token vive en memoria, la sesion vuelve por refresh.
    await page.goto("/cart");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText(product.title).first()).toBeVisible();

    await page.getByTestId("checkout-open").click();
    const dialog = page.getByRole("dialog", { name: "Confirmar compra" });
    await expect(dialog).toBeVisible();

    // Doble click (y un tercer click por las dudas) sobre el boton de confirmar.
    const confirm = dialog.getByRole("button", { name: /^Confirmar / });
    await confirm.dblclick();
    await confirm.click({ force: true, timeout: 1_000 }).catch(() => undefined);

    await expect(page).toHaveURL(/\/orders\/\d+$/);
    expect(state.checkoutRequests).toHaveLength(1);
    expect(state.checkoutRequests[0].key).toMatch(UUID_V4);
    await expect(page.getByText("VG-000501").first()).toBeVisible();
    expect(state.unhandled).toEqual([]);
  });

  test("tras un error transitorio, el reintento manda la MISMA Idempotency-Key", async ({ page }) => {
    const state = await mockApi(page, { checkoutFailures: [503] });
    await login(page);
    await expect(page).toHaveURL(/\/$/);
    await page.getByRole("button", { name: `Agregar ${PRODUCTS[1].title} al carrito` }).click();
    await expect.poll(() => state.cart.length).toBe(1);

    await page.goto("/cart");
    await page.getByTestId("checkout-open").click();
    const dialog = page.getByRole("dialog", { name: "Confirmar compra" });
    await dialog.getByRole("button", { name: /^Confirmar / }).click();

    // El error queda dentro del dialogo y el boton pasa a "Reintentar".
    const retry = dialog.getByRole("button", { name: /^Reintentar/ });
    await expect(retry).toBeVisible();
    await retry.click();

    await expect(page).toHaveURL(/\/orders\/\d+$/);
    expect(state.checkoutRequests).toHaveLength(2);
    expect(state.checkoutRequests[1].key).toBe(state.checkoutRequests[0].key);
  });

  test("sin sesion, agregar al carrito lleva al login y vuelve", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await page.getByRole("button", { name: `Agregar ${PRODUCTS[0].title} al carrito` }).click();
    await expect(page).toHaveURL(/\/login\?return=/);
  });
});
