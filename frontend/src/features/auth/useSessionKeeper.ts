import { useEffect } from "react";
import { REFRESH_MARGIN_MS } from "../../lib/api";
import { apiDateToMs } from "../../lib/format";
import { me } from "./auth.api";
import { onAuthMessage } from "./authChannel";
import { useAuthStore } from "./auth.store";
import { refreshOrEnd } from "./session";

/** Cada cuanto, como maximo, revalidamos `/auth/me` al volver a la pestana. */
const ME_REVALIDATE_MS = 30_000;

function samePermissions(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((p) => set.has(p));
}

/**
 * Mantiene viva la sesion mientras la app esta abierta:
 *
 * - refresh silencioso ~60 s antes de `expiresAtUtc`, solo con la pestana
 *   visible (en segundo plano se posterga hasta que vuelva);
 * - al volver a la pestana: refresh si hace falta y revalidacion de
 *   `/auth/me` (si un admin le cambio el rol, la UI se entera);
 * - sesion iniciada/cerrada en otra pestana ⇒ se replica aca.
 */
export function useSessionKeeper(): void {
  const token = useAuthStore((s) => s.token);
  const expiresAtUtc = useAuthStore((s) => s.expiresAtUtc);

  // Otras pestanas.
  useEffect(
    () =>
      onAuthMessage((message) => {
        const store = useAuthStore.getState();
        if (message.type === "logout") {
          if (store.user) store.logout();
          return;
        }
        if (store.user && store.user.id === message.session.user.id) {
          store.applyRefresh(message.session);
        } else {
          store.setSession(message.session);
        }
      }),
    []
  );

  // Refresh programado.
  useEffect(() => {
    if (!token) return;
    const expiresMs = apiDateToMs(expiresAtUtc);
    if (expiresMs === null) return;

    let pending = false;
    const delay = Math.max(0, expiresMs - REFRESH_MARGIN_MS - Date.now());
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") void refreshOrEnd();
      else pending = true;
    }, delay);

    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const remaining = expiresMs - Date.now();
      if (pending || remaining <= REFRESH_MARGIN_MS) {
        pending = false;
        void refreshOrEnd();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [token, expiresAtUtc]);

  // Revalidacion de identidad/permisos al volver a la pestana.
  useEffect(() => {
    if (!token) return;
    let lastCheck = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastCheck < ME_REVALIDATE_MS) return;
      lastCheck = Date.now();
      me()
        .then((fresh) => {
          const current = useAuthStore.getState().user;
          if (!current || current.id !== fresh.id) return;
          if (
            current.roleName !== fresh.roleName ||
            current.languageCode !== fresh.languageCode ||
            !samePermissions(current.permissions, fresh.permissions)
          ) {
            useAuthStore.getState().setUser(fresh);
          }
        })
        .catch(() => {
          /* el 401 ya lo maneja el interceptor; la red caida no es motivo de logout */
        });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [token]);
}
