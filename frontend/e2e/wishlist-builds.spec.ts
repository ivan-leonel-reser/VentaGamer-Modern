import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { login, mockApi, PRODUCTS } from "./mockApi";

/** Corre axe (WCAG 2.1 A/AA) y falla solo con violaciones serias o criticas. */
async function expectNoSeriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const serious = results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(" ")) }));
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
}

const [keyboard, mouse] = PRODUCTS;

test.describe("lista de deseos", () => {
  test("el corazon del catalogo agrega, /wishlist edita los avisos y quita", async ({ page }) => {
    const state = await mockApi(page, {
      wishlist: new Map([[keyboard.id, { notifyPriceDrop: true, notifyBackInStock: true, targetPrice: null }]]),
    });
    await login(page);

    // Toggle accesible: nombre con el producto y aria-pressed.
    const heart = page.getByRole("button", { name: `Agregar a deseos: ${mouse.title}` });
    await expect(heart).toHaveAttribute("aria-pressed", "false");
    await heart.click();
    await expect.poll(() => state.wishlist.has(mouse.id)).toBe(true);
    await expect(page.getByRole("button", { name: `Quitar de deseos: ${mouse.title}` })).toHaveAttribute(
      "aria-pressed",
      "true"
    );

    await page.goto("/wishlist");
    await expect(page.getByRole("heading", { level: 1, name: "Lista de deseos" })).toBeVisible();
    await expect(page.getByText("El agente vigía cuida tu lista")).toBeVisible();
    await expect(page.getByRole("link", { name: keyboard.title })).toBeVisible();
    await expect(page.getByRole("link", { name: mouse.title })).toBeVisible();
    await expectNoSeriousViolations(page);

    // Editar que vigila: precio objetivo + sin aviso de stock.
    const form = page.getByRole("form", { name: `Avisos para ${keyboard.title}` });
    await form.getByLabel("Precio objetivo (opcional)").fill("79,90");
    await form.getByLabel("Vuelva a haber stock").uncheck();
    await form.getByRole("button", { name: "Guardar avisos" }).click();
    await expect
      .poll(() => state.wishlist.get(keyboard.id))
      .toEqual({ notifyPriceDrop: true, notifyBackInStock: false, targetPrice: 79.9 });

    await page.getByRole("button", { name: `Quitar de deseos: ${mouse.title}` }).click();
    await expect.poll(() => state.wishlist.has(mouse.id)).toBe(false);
    await expect(page.getByRole("link", { name: mouse.title })).toHaveCount(0);
    expect(state.unhandled).toEqual([]);
  });
});

test.describe("armados guardados", () => {
  test("listado, renombrar y pasar al carrito con exito parcial visible", async ({ page }) => {
    const state = await mockApi(page, {
      builds: new Map([
        [
          901,
          {
            id: 901,
            name: "Setup streaming",
            items: [
              { productId: keyboard.id, quantity: 1 },
              { productId: mouse.id, quantity: 2 },
            ],
          },
        ],
      ]),
      buildCartFailures: [mouse.id],
    });
    await login(page);

    await page.goto("/builds");
    await expect(page.getByRole("heading", { level: 1, name: "Mis armados" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Setup streaming", exact: true })).toBeVisible();
    await expectNoSeriousViolations(page);

    await page.getByRole("link", { name: "Abrir: Setup streaming" }).click();
    await expect(page).toHaveURL(/\/builds\/901$/);
    await expect(page.getByRole("heading", { level: 1, name: "Setup streaming" })).toBeVisible();

    await page.getByLabel("Nombre del armado").fill("Setup streaming v2");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect.poll(() => state.builds.get(901)?.name).toBe("Setup streaming v2");
    await expect(page.getByRole("heading", { level: 1, name: "Setup streaming v2" })).toBeVisible();

    await page.getByRole("button", { name: "Pasar al carrito" }).click();
    const status = page.getByRole("status").filter({ hasText: "Entraron 1 de 2 productos" });
    await expect(status).toBeVisible();
    await expect(status).toContainText(mouse.title);
    await expect(status).toContainText("No hay stock suficiente");
    expect(state.cart.map((i) => i.productId)).toEqual([keyboard.id]);
    await expectNoSeriousViolations(page);
    expect(state.unhandled).toEqual([]);
  });

  test("sin armados muestra el estado vacio con el camino al armador", async ({ page }) => {
    await mockApi(page);
    await login(page);
    await page.goto("/builds");
    await expect(page.getByRole("heading", { name: "Todavía no guardaste armados" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Armar una PC/ }).first()).toBeVisible();
  });
});
