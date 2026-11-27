import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page, Route } from "@playwright/test";
import { mockApi } from "./mockApi";

/**
 * /build modo presupuesto: optimizador exacto (U7) y negociacion FIPA (U6).
 * Las rutas de /api/compatibility/* se registran DESPUES de mockApi, asi
 * Playwright las prueba primero.
 */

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

type Part = [type: string, id: number, title: string, price: number];

const BASE: Part[] = [
  ["Cpu", 24, "AMD Ryzen 5 7600", 199.99],
  ["Motherboard", 36, "MSI MAG B650 TOMAHAWK WIFI", 229.99],
  ["Ram", 50, "G.Skill Trident Z5 32GB DDR5 6400", 134.99],
  ["Gpu", 60, "Sapphire NITRO+ RX 7800 XT 16GB", 499.99],
  ["PowerSupply", 70, "Corsair SF750 750W", 164.99],
  ["Storage", 75, "WD Black SN850X 2TB", 159.99],
  ["Case", 83, "Lian Li LANCOOL 216", 109.99],
];

function buildOf(parts: Part[], reason = "Parte de la combinación de mayor utilidad") {
  const total = Number(parts.reduce((s, p) => s + p[3], 0).toFixed(2));
  return {
    useCase: "gaming1080",
    budget: 1500,
    total,
    remaining: Number((1500 - total).toFixed(2)),
    items: parts.map(([componentType, productId, title, price]) => ({
      componentType,
      productId,
      title,
      brand: null,
      model: null,
      price,
      stock: 5,
      imageUrl: null,
      alreadyOwned: false,
      reason,
    })),
    missingTypes: [],
    violations: [],
    warnings: [],
    estimatedWatts: 403,
    recommendedPsuWatts: 700,
    notes: [],
    repairIterations: 0,
    summary: `Build para Gaming 1080p: ${total} de 1500`,
  };
}

const swap = (index: number, part: Part): Part[] => BASE.map((p, i) => (i === index ? part : p));

const OPTIMIZE = {
  options: [
    { rank: 1, score: 5.2896, build: buildOf(BASE) },
    { rank: 2, score: 5.2873, build: buildOf(swap(3, ["Gpu", 54, "RTX 4070 SUPER 12GB", 599.99]), "Alternativa 2") },
    { rank: 3, score: 5.2871, build: buildOf(swap(1, ["Motherboard", 35, "ASUS TUF GAMING B650-PLUS", 199.99]), "Alternativa 3") },
  ],
  greedyScore: 5.2721,
  improvementPct: 0.33,
  stats: { nodesExplored: 8993, pruned: 17965, workers: 14, workItems: 98, elapsedMs: 11.12, sequentialMs: 41.5, exhaustive: true },
};

const NEGOTIATE = {
  build: buildOf(BASE, "Propuesta aceptada por el comprador"),
  transcript: [
    { seq: 1, performative: "cfp", sender: "Comprador", receivers: ["Vendedor CPU", "Vendedor GPU"], conversationId: "c-1", inReplyTo: null, content: "Busco CPU y GPU para gaming 1080p, hasta USD 750", atMs: 0.3 },
    { seq: 2, performative: "propose", sender: "Vendedor CPU", receivers: ["Comprador"], conversationId: "c-1", inReplyTo: "1", content: "AMD Ryzen 5 7600 a USD 199,99", atMs: 1.1 },
    { seq: 3, performative: "refuse", sender: "Vendedor GPU", receivers: ["Comprador"], conversationId: "c-1", inReplyTo: "1", content: "No tengo GPU por menos de USD 500", atMs: 1.4 },
    { seq: 4, performative: "accept-proposal", sender: "Comprador", receivers: ["Vendedor CPU"], conversationId: "c-1", inReplyTo: "2", content: "Acepto el Ryzen 5 7600", atMs: 2.2 },
    { seq: 5, performative: "inform-done", sender: "Vendedor CPU", receivers: ["Comprador"], conversationId: "c-1", inReplyTo: "4", content: "Reservado", atMs: 2.9 },
  ],
  rounds: 2,
  agents: [
    { name: "Comprador", kind: "buyer", componentTypes: [] },
    { name: "Vendedor CPU", kind: "seller", componentTypes: ["Cpu"] },
    { name: "Vendedor GPU", kind: "seller", componentTypes: ["Gpu"] },
  ],
  elapsedMs: 3.4,
};

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

type Options = { optimize?: (route: Route) => Promise<void>; negotiate?: (route: Route) => Promise<void> };

async function mockCompatibility(page: Page, options: Options = {}) {
  const seen = { optimize: [] as unknown[], negotiate: 0 };
  await page.route(
    (url) => url.pathname.startsWith("/api/compatibility/"),
    async (route, request) => {
      const path = new URL(request.url()).pathname.replace(/^\/api\/compatibility/, "");
      if (path === "/use-cases") return json(route, 200, ["gaming1080", "gaming1440", "office"]);
      if (path === "/build") return json(route, 200, buildOf(swap(3, ["Gpu", 61, "RX 7700 XT 12GB", 449.99])));
      if (path === "/optimize") {
        seen.optimize.push(request.postDataJSON());
        return options.optimize ? options.optimize(route) : json(route, 200, OPTIMIZE);
      }
      if (path === "/negotiate") {
        seen.negotiate += 1;
        return options.negotiate ? options.negotiate(route) : json(route, 200, NEGOTIATE);
      }
      return route.fulfill({ status: 404 });
    }
  );
  return seen;
}

const BUILD_URL = "/build?budget=1500&useCase=gaming1080";

test.describe("armador: optimizador exacto y negociacion", () => {
  test("ver las 3 mejores opciones, la mejora vs el greedy y las metricas (axe)", async ({ page }) => {
    await mockApi(page);
    const seen = await mockCompatibility(page);
    await page.goto(BUILD_URL);

    await page.getByRole("button", { name: "Ver las 3 mejores opciones" }).click();
    await expect(page.getByRole("heading", { name: "Las 3 mejores opciones" })).toBeFocused();
    await expect(page.getByTestId("optimizer-option")).toHaveCount(3);
    await expect(page.getByRole("heading", { name: "Opción 1" })).toBeVisible();
    await expect(page.getByText("+0,33 %")).toBeVisible();
    await expect(page.getByTestId("optimizer-stats")).toContainText("8.993");
    await expect(page.getByText(/Búsqueda exhaustiva/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Agregar todo al carrito: opción 2" })).toBeVisible();

    expect(seen.optimize[0]).toMatchObject({ budget: 1500, useCase: "gaming1080", top: 3, parallel: true });
    await expectNoSeriousViolations(page);
  });

  test("optimizador ocupado (503): banner con reintento", async ({ page }) => {
    await mockApi(page);
    let calls = 0;
    await mockCompatibility(page, {
      optimize: async (route) => {
        calls += 1;
        if (calls === 1) {
          return route.fulfill({
            status: 503,
            contentType: "application/problem+json",
            body: JSON.stringify({ status: 503, title: "Ocupado", detail: "Ocupado", error: "optimizador_ocupado" }),
          });
        }
        return json(route, 200, OPTIMIZE);
      },
    });
    await page.goto(BUILD_URL);
    await page.getByRole("button", { name: "Ver las 3 mejores opciones" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "optimizador está ocupado" });
    await expect(alert).toBeVisible();
    await alert.getByRole("button", { name: /Reintentar/ }).click();
    await expect(page.getByTestId("optimizer-option")).toHaveCount(3);
  });

  test("negociacion FIPA: linea de tiempo del dialogo entre agentes", async ({ page }) => {
    await mockApi(page);
    await mockCompatibility(page);
    await page.goto(BUILD_URL);

    await page.getByRole("button", { name: /Negociar entre agentes/ }).click();
    await expect(page.getByRole("heading", { name: "Armado negociado" })).toBeFocused();
    const timeline = page.getByRole("list", { name: "Mensajes FIPA-ACL en orden" });
    await expect(timeline.getByRole("listitem")).toHaveCount(5);
    await expect(timeline.getByRole("listitem").first()).toContainText("Pide cotización");
    await expect(timeline).toContainText("Rechaza el pedido");
    await expect(timeline).toContainText("Acepta la propuesta");
    await expectNoSeriousViolations(page);
  });

  test("si /negotiate todavia no existe (404) la opcion se retira sin error", async ({ page }) => {
    await mockApi(page);
    const seen = await mockCompatibility(page, { negotiate: (route) => route.fulfill({ status: 404 }) });
    await page.goto(BUILD_URL);

    await page.getByRole("button", { name: /Negociar entre agentes/ }).click();
    await expect(page.getByTestId("negotiation-unavailable")).toBeVisible();
    await expect(page.getByRole("button", { name: /Negociar entre agentes/ })).toHaveCount(0);
    // Ningun banner de error de la negociacion (otros `role=alert` del shell no cuentan).
    await expect(page.getByRole("alert").filter({ hasText: /FIPA|negoci|no encontr/i })).toHaveCount(0);

    // En la misma sesion ya no se ofrece.
    await page.reload();
    await expect(page.getByRole("button", { name: "Ver las 3 mejores opciones" })).toBeVisible();
    await expect(page.getByTestId("negotiation-panel")).toHaveCount(0);
    expect(seen.negotiate).toBe(1);
  });
});
