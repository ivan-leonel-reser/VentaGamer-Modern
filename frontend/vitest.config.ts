import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/**
 * Tests unitarios y de componentes (C3). Config aparte de vite.config.ts
 * para no arrastrar el plugin de la PWA ni el proxy al backend.
 */
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    restoreMocks: true,
    // Formatos con Intl: fijamos zona para que las fechas no dependan de la maquina.
    env: { TZ: "UTC" },
  },
});
