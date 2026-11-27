import { endSession, refreshSession } from "../../lib/api";
import { logoutRemote, toSession } from "./auth.api";
import { broadcastLogout, broadcastSession } from "./authChannel";
import { clearSessionHint, hasSessionHint, useAuthStore } from "./auth.store";
import type { AuthResponse } from "./auth.types";

/**
 * Ciclo de vida de la sesion del lado del cliente.
 *
 * - El access token (JWT de 30 min) vive SOLO en memoria.
 * - La continuidad la da la cookie HttpOnly `vg_refresh` del backend:
 *   `POST /auth/refresh` devuelve un AuthResponse nuevo y rota la cookie.
 */

/**
 * Al arrancar: si hubo sesion en este navegador intentamos recuperarla con
 * la cookie antes de declarar "no logueado". Un 401/404 (endpoint todavia no
 * desplegado) equivale a "sin sesion".
 */
export async function bootstrapSession(): Promise<void> {
  const store = useAuthStore.getState();
  if (store.token || !hasSessionHint()) {
    store.markReady();
    return;
  }
  const result = await refreshSession();
  if (!result.ok && result.reason === "rejected") clearSessionHint();
  useAuthStore.getState().markReady();
}

/** Login / registro exitoso: guarda la sesion y avisa a las otras pestanas. */
export function startSession(res: AuthResponse): void {
  const session = toSession(res);
  useAuthStore.getState().setSession(session);
  broadcastSession(session);
}

/** Cierre de sesion pedido por el usuario. */
export async function signOut(): Promise<void> {
  try {
    await logoutRemote();
  } catch {
    // Best-effort: aunque el backend no responda, localmente la sesion muere.
  }
  useAuthStore.getState().logout();
  broadcastLogout();
}

/** Refresh silencioso; si el backend lo rechaza, la sesion termina. */
export async function refreshOrEnd(): Promise<boolean> {
  const result = await refreshSession();
  if (result.ok) return true;
  if (result.reason === "rejected") endSession("expired");
  return false;
}
