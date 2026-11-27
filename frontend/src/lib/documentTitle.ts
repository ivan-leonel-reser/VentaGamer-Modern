import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { create } from "zustand";

/**
 * Titulo de la pestana.
 *
 * Cada ruta declara `handle.titleKey` y `<RouteEffects/>` lo traduce. Una
 * pantalla con titulo dinamico (el nombre del producto) llama a
 * `useDocumentTitle(nombre)`, que gana mientras esa pantalla este montada.
 * Va por store y no por `document.title` directo porque los efectos de los
 * hijos corren ANTES que los del padre: RouteEffects lo pisaba.
 */
type TitleOverride = { path: string; title: string } | null;

export const useTitleStore = create<{ override: TitleOverride }>(() => ({ override: null }));

export const APP_TITLE = "VentaGamer";

export function composeTitle(page: string | null | undefined): string {
  return page ? `${page} · ${APP_TITLE}` : APP_TITLE;
}

export function useDocumentTitle(title: string | null | undefined): void {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!title) return;
    useTitleStore.setState({ override: { path: pathname, title } });
    return () => {
      const current = useTitleStore.getState().override;
      if (current?.path === pathname && current.title === title) {
        useTitleStore.setState({ override: null });
      }
    };
  }, [title, pathname]);
}

export type RouteHandle = { titleKey?: string };
