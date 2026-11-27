import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Fuentes self-hosted (antes salian de Google Fonts, que la CSP de nginx
// bloqueaba y que no andaban offline). Solo el subset latin: cubre es/en/pt.
import "@fontsource/orbitron/latin-500.css";
import "@fontsource/orbitron/latin-600.css";
import "@fontsource/orbitron/latin-700.css";
import "@fontsource/orbitron/latin-800.css";
import "@fontsource/orbitron/latin-900.css";
import "@fontsource/rajdhani/latin-400.css";
import "@fontsource/rajdhani/latin-500.css";
import "@fontsource/rajdhani/latin-600.css";
import "@fontsource/rajdhani/latin-700.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "@fontsource/jetbrains-mono/latin-600.css";
import "./index.css";
import App from "./App.tsx";
import { bootstrapSession } from "./features/auth/session";
import { reloadOnceForChunkError } from "./lib/chunkReload";
import { initialLanguage, loadLanguage } from "./lib/i18n";

// Un <link rel=modulepreload> que falla (chunk borrado por un deploy) llega
// por este evento y no como excepcion de import().
window.addEventListener("vite:preloadError", (event) => {
  if (reloadOnceForChunkError()) event.preventDefault();
});

// La sesion se recupera en paralelo (las rutas protegidas esperan con
// `status: "checking"`); el idioma SI se espera para no pintar en espanol
// y cambiar a ingles un instante despues.
void bootstrapSession();

loadLanguage(initialLanguage()).finally(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
});
