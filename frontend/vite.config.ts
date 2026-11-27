import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

/*
 * Service worker (vite-plugin-pwa / Workbox generateSW):
 * - precache del shell (HTML, JS, CSS, fuentes, iconos);
 * - NetworkFirst para GET /api/products* (catalogo offline con lo ultimo visto);
 * - /api/auth, /api/cart, /api/orders y /hubs NO matchean ninguna regla de
 *   runtimeCaching, asi que van siempre a la red (nunca se cachean datos de
 *   sesion, carrito ni pedidos).
 */
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // "prompt": la version nueva espera a que el usuario acepte (ver PwaUpdatePrompt).
      registerType: "prompt",
      injectRegister: false,
      includeAssets: ["favicon.svg", "apple-touch-icon-180x180.png"],
      manifest: {
        id: "/",
        name: "VentaGamer",
        short_name: "VentaGamer",
        description:
          "Consolas, juegos, periféricos y componentes de PC con armador de PC compatible.",
        lang: "es",
        dir: "ltr",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "any",
        background_color: "#05060a",
        theme_color: "#05060a",
        categories: ["shopping", "games"],
        icons: [
          { src: "pwa-64x64.png", sizes: "64x64", type: "image/png" },
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          {
            src: "maskable-icon-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
        shortcuts: [
          { name: "Catálogo", url: "/", icons: [{ src: "pwa-192x192.png", sizes: "192x192" }] },
          {
            name: "Armá tu PC",
            url: "/build",
            icons: [{ src: "pwa-192x192.png", sizes: "192x192" }],
          },
        ],
      },
      workbox: {
        // Shell + chunks + fuentes. Los JSON de idiomas viajan como chunks JS.
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,webmanifest}"],
        navigateFallback: "/index.html",
        // La API, el hub y swagger/openapi nunca se responden con el shell.
        navigateFallbackDenylist: [/^\/api\//, /^\/hubs\//, /^\/swagger/, /^\/openapi/],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Catalogo: red primero (precio y stock frescos) y, sin red, lo ultimo visto.
            // OJO: workbox serializa estas funciones dentro de sw.js, no pueden
            // usar variables de este archivo.
            urlPattern: ({ url, request, sameOrigin }) =>
              sameOrigin && request.method === "GET" && url.pathname.startsWith("/api/products"),
            handler: "NetworkFirst",
            options: {
              cacheName: "api-products",
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Capa remota de traducciones: cambia poco.
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && url.pathname.startsWith("/api/i18n/"),
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "api-i18n",
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 7 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Fotos de producto (Unsplash, respuestas opacas): cache con tope.
            urlPattern: ({ url }) => url.hostname === "images.unsplash.com",
            handler: "CacheFirst",
            options: {
              cacheName: "product-images",
              expiration: { maxEntries: 150, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:5050",
        changeOrigin: true,
      },
      // SignalR usa WebSocket: necesita ws:true para que Vite tunelee el upgrade.
      "/hubs": {
        target: "http://localhost:5050",
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    // Las fuentes de @fontsource se emiten como archivos (precacheables), no inline.
    assetsInlineLimit: 0,
  },
});
