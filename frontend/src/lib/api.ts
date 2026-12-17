import axios, { AxiosHeaders } from "axios";
import type { AxiosError, InternalAxiosRequestConfig } from "axios";
import { broadcastLogout, broadcastSession } from "../features/auth/authChannel";
import { sessionMsRemaining, useAuthStore } from "../features/auth/auth.store";
import type { AuthResponse, Session } from "../features/auth/auth.types";
import { toSession } from "../features/auth/toSession";

declare module "axios" {
  interface AxiosRequestConfig {
    /** No intentar refresh ante un 401 (login, register, refresh, logout, i18n). */
    skipAuthRefresh?: boolean;
    /** Marca interna: la request ya se reintento una vez tras un refresh. */
    _retried?: boolean;
  }
}

export const API_BASE_URL = "/api";

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { "Content-Type": "application/json" },
  // La cookie HttpOnly `vg_refresh` (Path=/api/auth) tiene que viajar.
  withCredentials: true,
});

/** Cliente sin interceptores: solo para el refresh (si no, un 401 del refresh dispara otro refresh). */
const bare = axios.create({ baseURL: API_BASE_URL, withCredentials: true, timeout: 15_000 });
/** Expuesto para los tests (adapter falso); la app no lo usa directo. */
export { bare as refreshClient };

/* ------------------------------------------------------------------ *
 * Eventos de sesion
 *
 * `lib/api.ts` no puede navegar ni mostrar toasts (no vive en el arbol de
 * React), asi que avisa por un emisor minimo. `<SessionWatcher/>` se
 * suscribe y hace el toast + redirect a /login?return=...
 * ------------------------------------------------------------------ */

export type SessionEndedReason = "expired" | "unauthorized";
type SessionEndedListener = (reason: SessionEndedReason) => void;

const sessionListeners = new Set<SessionEndedListener>();
let lastEmitAt = 0;

/** Se suscribe al fin de sesion. Devuelve la funcion para desuscribirse. */
export function onSessionEnded(listener: SessionEndedListener): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

/**
 * Notifica el fin de sesion (con antirrebote de 1s: si vencen 6 requests
 * en paralelo queremos UN solo toast y UN solo redirect).
 */
export function notifySessionEnded(reason: SessionEndedReason): void {
  const now = Date.now();
  if (now - lastEmitAt < 1_000) return;
  lastEmitAt = now;
  for (const listener of sessionListeners) {
    try {
      listener(reason);
    } catch (err) {
      console.error("[api] listener de sesion fallo", err);
    }
  }
}

/** Cierra la sesion local (todas las pestanas) y avisa a la UI. */
export function endSession(reason: SessionEndedReason): void {
  const hadSession = !!useAuthStore.getState().user;
  useAuthStore.getState().logout();
  broadcastLogout();
  if (hadSession) notifySessionEnded(reason);
}

/* ------------------------------------------------------------------ *
 * Refresh de sesion
 *
 * - UN solo refresh en vuelo por pestana (las requests que reciben 401 a la
 *   vez esperan la misma promesa).
 * - Entre pestanas se serializa con Web Locks: la cookie rota en cada
 *   refresh, y dos pestanas usando la misma cookie a la vez se pisaban.
 * ------------------------------------------------------------------ */

/** Cuanto antes del vencimiento renovamos (proactivo y en el interceptor). */
export const REFRESH_MARGIN_MS = 60_000;

export type RefreshResult =
  | { ok: true; session: Session }
  | { ok: false; reason: "rejected" | "network" };

let refreshInflight: Promise<RefreshResult> | null = null;

async function runExclusive<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks?.request) return fn();
  return locks.request("ventagamer-auth-refresh", fn);
}

async function doRefresh(tokenBefore: string | null): Promise<RefreshResult> {
  // Mientras esperabamos el lock, otra pestana pudo renovar y mandarnos el
  // token nuevo por BroadcastChannel: si ya hay uno distinto y fresco, listo.
  const current = useAuthStore.getState();
  if (
    current.token &&
    current.user &&
    current.expiresAtUtc &&
    current.token !== tokenBefore &&
    sessionMsRemaining() > REFRESH_MARGIN_MS
  ) {
    return {
      ok: true,
      session: { token: current.token, expiresAtUtc: current.expiresAtUtc, user: current.user },
    };
  }

  try {
    const { data } = await bare.post<AuthResponse>("/auth/refresh");
    const session = toSession(data);
    useAuthStore.getState().applyRefresh(session);
    broadcastSession(session);
    return { ok: true, session };
  } catch (err) {
    const status = axios.isAxiosError(err) ? err.response?.status : undefined;
    // Sin respuesta (offline, timeout), limitador (429) o caida del servidor (5xx) no son un
    // rechazo de la cookie: no tiramos la sesion, se reintenta en la proxima llamada.
    if (status === undefined || status === 429 || status >= 500) return { ok: false, reason: "network" };
    return { ok: false, reason: "rejected" };
  }
}

/** Renueva el access token con la cookie de refresh (deduplicado). */
export function refreshSession(): Promise<RefreshResult> {
  if (!refreshInflight) {
    const tokenBefore = useAuthStore.getState().token;
    refreshInflight = runExclusive(() => doRefresh(tokenBefore)).finally(() => {
      refreshInflight = null;
    });
  }
  return refreshInflight;
}

/** Token vigente, renovandolo si esta por vencer (lo usa el hub de SignalR). */
export async function getValidAccessToken(): Promise<string> {
  const { token } = useAuthStore.getState();
  if (token && sessionMsRemaining() <= REFRESH_MARGIN_MS) {
    const result = await refreshSession();
    if (!result.ok && result.reason === "rejected") endSession("expired");
  }
  return useAuthStore.getState().token ?? "";
}

/* ------------------------------------------------------------------ *
 * Interceptores
 * ------------------------------------------------------------------ */

function withAuthorization(config: InternalAxiosRequestConfig): InternalAxiosRequestConfig {
  const { token } = useAuthStore.getState();
  const headers = AxiosHeaders.from(config.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  else headers.delete("Authorization");
  config.headers = headers;
  return config;
}

function sentWithToken(config: InternalAxiosRequestConfig): boolean {
  return !!AxiosHeaders.from(config.headers).get("Authorization");
}

// Request: si el token ya vencio (o vence en segundos) renovamos ANTES de
// mandar, en vez de comernos un 401 seguro.
api.interceptors.request.use(async (config) => {
  const { token } = useAuthStore.getState();
  if (token && !config.skipAuthRefresh && sessionMsRemaining() <= 5_000) {
    const result = await refreshSession();
    if (!result.ok && result.reason === "rejected") endSession("expired");
  }
  return withAuthorization(config);
});

// Response: 401 de una request autenticada ⇒ un refresh y UN reintento.
api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const config = error.config;
    if (error.response?.status !== 401 || !config || config.skipAuthRefresh) {
      return Promise.reject(error);
    }
    if (!sentWithToken(config)) return Promise.reject(error);

    if (config._retried) {
      endSession("unauthorized");
      return Promise.reject(error);
    }

    config._retried = true;
    const result = await refreshSession();
    if (result.ok) return api.request(withAuthorization(config));
    if (result.reason === "rejected") endSession("unauthorized");
    return Promise.reject(error);
  }
);

/* ------------------------------------------------------------------ *
 * Idempotencia
 * ------------------------------------------------------------------ */

/** UUID v4. `crypto.randomUUID` no existe fuera de contextos seguros (http en LAN). */
export function newIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** `true` si el error es una cancelacion (AbortController), no una falla real. */
export function isCanceledError(err: unknown): boolean {
  return axios.isCancel(err);
}
