import axios, {
  AxiosError,
  AxiosHeaders,
  type InternalAxiosRequestConfig,
} from "axios";
import { isSessionExpired, useAuthStore } from "../features/auth/auth.store";

export const api = axios.create({
  baseURL: "/api",
  headers: { "Content-Type": "application/json" },
});

/* ------------------------------------------------------------------ *
 * Eventos de sesion
 *
 * `lib/api.ts` no puede navegar ni mostrar toasts (no vive en el arbol
 * de React), asi que avisa por un emisor minimo. `<SessionWatcher/>` en
 * App.tsx se suscribe y hace el toast + redirect a /login?return=...
 * Esto tambien evita el ciclo de imports api ↔ componentes.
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

/* ------------------------------------------------------------------ *
 * Interceptores
 * ------------------------------------------------------------------ */

// Request: adjunta el JWT y desloguea proactivamente si ya vencio (bug M4).
api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const { token, logout } = useAuthStore.getState();
  if (!token) return config;

  if (isSessionExpired()) {
    logout();
    notifySessionEnded("expired");
    return config; // sale sin Authorization: el backend responde 401/publico
  }

  const headers = AxiosHeaders.from(config.headers);
  headers.set("Authorization", `Bearer ${token}`);
  config.headers = headers;
  return config;
});

// Response: 401 ⇒ logout + aviso global (antes era un logout mudo).
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401) {
      const { token, logout } = useAuthStore.getState();
      if (token) {
        logout();
        notifySessionEnded("unauthorized");
      }
    }
    return Promise.reject(error);
  }
);

/* ------------------------------------------------------------------ *
 * Errores
 * ------------------------------------------------------------------ */

export type ApiError = {
  status: number;
  message: string;
};

export function toApiError(err: unknown): ApiError {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { error?: string; message?: string } | undefined;
    return {
      status: err.response?.status ?? 0,
      message: data?.message ?? data?.error ?? err.message,
    };
  }
  return { status: 0, message: err instanceof Error ? err.message : "Error desconocido" };
}

/** Mensaje listo para mostrar (usar en `onError` de mutaciones). */
export function toErrorMessage(err: unknown): string {
  return toApiError(err).message;
}

/** `true` si el error es una cancelacion (AbortController), no una falla real. */
export function isCanceledError(err: unknown): boolean {
  return axios.isCancel(err);
}
