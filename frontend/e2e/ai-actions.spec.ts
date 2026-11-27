import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page, Route } from "@playwright/test";
import { login, mockApi, USER } from "./mockApi";

/**
 * Propuestas del asistente (human-in-the-loop): la tarjeta aparece en el chat
 * GG con Confirmar / Rechazar y, con el chat cerrado, un toast que lo abre.
 * Los mocks de este archivo se registran DESPUES de `mockApi`, asi que tienen
 * prioridad (Playwright prueba las rutas en orden inverso).
 */

const SUMMARY = "Agregar 1 × Teclado mecánico HyperKey (US$ 89,90 c/u) a tu carrito";
const CHAT_USER = { ...USER, permissions: [...USER.permissions, "chat.use"] };

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

function proposal(status = "Pending") {
  const now = Date.now();
  return {
    id: "0b7d1c9e-5a8f-4c1e-9d2b-3f4a5b6c7d8e",
    kind: "cart.add",
    summary: SUMMARY,
    status,
    createdAtUtc: new Date(now - 30_000).toISOString(),
    expiresAtUtc: new Date(now + 9 * 60_000).toISOString(),
    productId: 11,
    quantity: 1,
    failureCode: null,
  };
}

async function mockChatUser(page: Page) {
  const state = await mockApi(page);
  const auth = () => ({
    accessToken: "token-de-prueba",
    expiresAtUtc: new Date(Date.now() + 30 * 60_000).toISOString(),
    user: CHAT_USER,
  });
  await page.route("**/api/auth/login", (route) => {
    state.loggedIn = true;
    return json(route, 200, auth());
  });
  await page.route("**/api/auth/refresh", (route) =>
    state.loggedIn ? json(route, 200, auth()) : json(route, 401, { status: 401, error: "refresh_invalido" })
  );
  await page.route("**/api/auth/me", (route) => json(route, 200, CHAT_USER));

  const calls: string[] = [];
  let pending = [proposal()];
  await page.route("**/api/ai/actions", (route) => json(route, 200, pending));
  await page.route(/\/api\/ai\/actions\/[^/]+\/confirm$/, (route) => {
    calls.push("confirm");
    pending = [];
    const item = {
      cartItemId: 1100,
      productId: 11,
      productTitle: "Teclado mecánico HyperKey",
      category: "Peripheral",
      imageUrl: null,
      unitPrice: 89.9,
      quantity: 1,
      lineTotal: 89.9,
      isAvailable: true,
    };
    state.cart = [item];
    return json(route, 200, { action: proposal("Confirmed"), cart: { id: 1, items: [item], total: 89.9 } });
  });
  return { state, calls };
}

async function expectNoSeriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const serious = results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({ id: v.id, help: v.help, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(" ")) }));
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
}

test("propuesta pendiente: toast con el chat cerrado, tarjeta en el chat y confirmar", async ({ page }) => {
  const { calls } = await mockChatUser(page);
  await login(page);

  // Chat cerrado: el toast avisa y lleva al chat.
  await expect(page.getByText("Tenés 1 propuesta del asistente esperando tu confirmación.")).toBeVisible();
  await page.getByRole("button", { name: "Ver en el chat" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(SUMMARY, { exact: true })).toBeVisible();
  await expect(dialog.getByText(/vence en \d+:\d{2}/)).toBeVisible();
  await expectNoSeriousViolations(page);

  await dialog.getByRole("button", { name: `Confirmar: ${SUMMARY}` }).click();
  await expect(dialog.getByText(`Listo: ${SUMMARY}`)).toBeVisible();
  await expect(dialog.getByTestId("ai-action-card")).toHaveCount(0);
  expect(calls).toEqual(["confirm"]);
});
