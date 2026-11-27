import { defineConfig, devices } from "@playwright/test";

/**
 * E2E (C3). Todo el backend se simula con `page.route` (e2e/mockApi.ts): no
 * hace falta la API en :5050 ni la base.
 *
 * Se prueba el build de produccion (`vite build` + `vite preview`): el dev
 * server re-optimiza dependencias y recarga la pagina en medio de un test.
 *
 * Navegador: por defecto el Google Chrome instalado (`channel: "chrome"`),
 * asi no hay que bajar nada. En CI: `npx playwright install chromium` y
 * `PW_CHANNEL=chromium npm run test:e2e`.
 */
const PORT = Number(process.env.E2E_PORT ?? 4179);
const channel = process.env.PW_CHANNEL || "chrome";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  // Pocos workers: cada uno levanta un Chrome entero; con muchos en paralelo
  // los tests se pisan por CPU y los timeouts mienten.
  workers: process.env.CI ? 2 : 3,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : [["list"]],
  timeout: 30_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "es-AR",
    timezoneId: "America/Argentina/Buenos_Aires",
    // El SW de la PWA cachearia respuestas entre tests y se saltearia los mocks.
    serviceWorkers: "block",
    // Sin animaciones de entrada: los clicks no esperan a que el layout se asiente.
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel } },
    { name: "pixel-7", use: { ...devices["Pixel 7"], channel } },
    // Viewport, DPR y user agent de iPhone 14, pero sobre Chromium.
    { name: "iphone-14", use: { ...devices["iPhone 14"], browserName: "chromium", channel } },
  ],
  webServer: {
    command: `npx vite build --logLevel warn && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
