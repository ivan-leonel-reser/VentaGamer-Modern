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
 * Al arrancar sin token en memoria se intenta SIEMPRE un refresh con la
 * cookie antes de declarar "no logueado" (la cookie es HttpOnly: el front no
 * puede saber si existe). Un 401/404 (endpoint todavia no desplegado)
 * equivale a "sin sesion". Mientras tanto `status` es "checking" y las rutas
 * protegidas esperan en vez de mandar a /login.
 */
export async function bootstrapSession(): Promise<void> {
  if (useAuthStore.getState().token) {
    useAuthStore.getState().markReady();
    return;
  }
  const result = await refreshSession();
  if (!result.ok && result.reason === "rejected") clearSessionHint();
  useAuthStore.getState().markReady();
}

/** Hubo sesion en este navegador (para mostrar "recuperando sesion…"). */
export { hasSessionHint };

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
