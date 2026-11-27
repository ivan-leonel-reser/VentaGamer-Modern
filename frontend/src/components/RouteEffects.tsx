import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useMatches } from "react-router-dom";
import { composeTitle, useTitleStore } from "../lib/documentTitle";
import type { RouteHandle } from "../lib/documentTitle";

/** Cuantos frames esperamos a que aparezca el h1 (las pantallas lazy tardan). */
const MAX_FRAMES = 90;

/**
 * Efectos globales de navegacion (a11y):
 * - `<title>` por ruta (traducido) — antes todas las pestanas decian "VentaGamer";
 * - al cambiar de pantalla, scroll arriba y foco al `h1` de la nueva pagina:
 *   en una SPA el lector de pantalla no se entera de que cambio la pagina si
 *   el foco se queda en el link que se toco.
 */
export function RouteEffects() {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const matches = useMatches();
  const override = useTitleStore((s) => s.override);

  const titleKey = [...matches]
    .reverse()
    .map((m) => (m.handle as RouteHandle | undefined)?.titleKey)
    .find(Boolean);

  const pageTitle =
    override && override.path === location.pathname
      ? override.title
      : titleKey
        ? t(titleKey)
        : null;

  useEffect(() => {
    document.title = composeTitle(pageTitle);
  }, [pageTitle, i18n.language]);

  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (!location.hash) window.scrollTo({ top: 0, left: 0 });

    let frames = 0;
    let raf = 0;
    const focusHeading = () => {
      const heading = document.querySelector<HTMLElement>("#main h1");
      if (heading) {
        if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
        heading.focus({ preventScroll: true });
        return;
      }
      frames += 1;
      if (frames < MAX_FRAMES) raf = window.requestAnimationFrame(focusHeading);
    };
    raf = window.requestAnimationFrame(focusHeading);
    return () => window.cancelAnimationFrame(raf);
    // Solo el pathname: cambiar filtros (?search=) o el hash no es "otra pagina".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  return null;
}
