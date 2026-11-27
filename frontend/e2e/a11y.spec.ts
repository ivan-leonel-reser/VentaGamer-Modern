import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { login, mockApi, PRODUCTS } from "./mockApi";

/** Corre axe (WCAG 2.1 A/AA) y falla solo con violaciones serias o criticas. */
async function expectNoSeriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const serious = results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
    }));
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
}

test.describe("accesibilidad (axe)", () => {
  test("catalogo anonimo", async ({ page }) => {
    await mockApi(page);
    await page.goto("/");
    await expect(page.getByRole("button", { name: `Agregar ${PRODUCTS[0].title} al carrito` })).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test("login", async ({ page }) => {
    await mockApi(page);
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Entrar" })).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test("carrito con el dialogo de confirmacion abierto", async ({ page }) => {
    const state = await mockApi(page);
    await login(page);
    await page.getByRole("button", { name: `Agregar ${PRODUCTS[0].title} al carrito` }).click();
    await expect.poll(() => state.cart.length).toBe(1);
    await page.goto("/cart");
    await expect(page.getByTestId("checkout-open")).toBeVisible();
    await expectNoSeriousViolations(page);

    await page.getByTestId("checkout-open").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectNoSeriousViolations(page);
  });

  test("detalle del pedido recien comprado", async ({ page }) => {
    const state = await mockApi(page);
    await login(page);
    await page.getByRole("button", { name: `Agregar ${PRODUCTS[1].title} al carrito` }).click();
    await expect.poll(() => state.cart.length).toBe(1);
    await page.goto("/cart");
    await page.getByTestId("checkout-open").click();
    await page.getByRole("dialog").getByRole("button", { name: /^Confirmar / }).click();
    await expect(page).toHaveURL(/\/orders\/\d+$/);
    await expect(page.getByText("VG-000501").first()).toBeVisible();
    await expectNoSeriousViolations(page);
  });
});
