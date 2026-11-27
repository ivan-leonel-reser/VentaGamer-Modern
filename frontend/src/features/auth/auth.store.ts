import { create } from "zustand";
import { apiDateToMs } from "../../lib/format";
import { queryClient } from "../../lib/queryClient";
import type { Session, UserInfo } from "./auth.types";

/** Margen de seguridad: damos por vencida la sesion 5s antes del corte real. */
const EXPIRY_SKEW_MS = 5_000;

/**
 * Pista (no secreta) de que hubo sesion en este navegador: si esta, al
 * arrancar se intenta `POST /auth/refresh` con la cookie HttpOnly. Sin la
 * pista, un visitante anonimo no dispara un 401 en cada carga.
 */
const SESSION_HINT_KEY = "ventagamer.session";

/** Clave vieja: guardaba el JWT en localStorage. Se borra al arrancar. */
export const LEGACY_AUTH_STORAGE_KEY = "ventagamer.auth";

function safeStorage(action: (storage: Storage) => void): void {
  try {
    action(localStorage);
  } catch {
    /* storage bloqueado (modo privado, politicas): no es critico */
  }
}

export function hasSessionHint(): boolean {
  try {
    return localStorage.getItem(SESSION_HINT_KEY) === "1";
  } catch {
    return false;
  }
}

export function setSessionHint(): void {
  safeStorage((s) => s.setItem(SESSION_HINT_KEY, "1"));
}

export function clearSessionHint(): void {
  safeStorage((s) => s.removeItem(SESSION_HINT_KEY));
}

// El access token ya NO se persiste (el refresh vive en una cookie HttpOnly):
// limpiamos el que pudo haber dejado la version anterior.
safeStorage((s) => s.removeItem(LEGACY_AUTH_STORAGE_KEY));

/**
 * `checking` ⇒ hay pista de sesion y todavia no sabemos si el refresh la
 * recupera: las rutas protegidas esperan en vez de mandar a /login.
 */
export type AuthStatus = "checking" | "ready";

type AuthState = {
  token: string | null;
  expiresAtUtc: string | null;
  user: UserInfo | null;
  status: AuthStatus;
  /** Login / registro / sesion recibida de otra pestana. */
  setSession: (data: Session) => void;
  /** Refresh silencioso: misma identidad, NO limpia la cache. */
  applyRefresh: (data: Session) => void;
  /** Datos frescos de `/auth/me` (rol o permisos cambiados). */
  setUser: (user: UserInfo) => void;
  logout: () => void;
  markReady: () => void;
  hasPermission: (permission: string) => boolean;
  hasAnyPermission: (permissions: string[]) => boolean;
  hasAllPermissions: (permissions: string[]) => boolean;
};

/** ¿El token con este vencimiento ya expiro? (sin token ⇒ false) */
function expired(token: string | null, expiresAtUtc: string | null): boolean {
  if (!token) return false;
  const ms = apiDateToMs(expiresAtUtc);
  if (ms === null) return false; // sin dato confiable no deslogueamos de prepo
  return ms - EXPIRY_SKEW_MS <= Date.now();
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  token: null,
  expiresAtUtc: null,
  user: null,
  // "checking" hasta que bootstrapSession() intente el refresh con la cookie.
  status: "checking",
  setSession: ({ token, expiresAtUtc, user }) => {
    const previous = get().user;
    set({ token, expiresAtUtc, user, status: "ready" });
    setSessionHint();
    // Bug M5: la cache del usuario anterior no puede sobrevivir al login.
    if (!previous || previous.id !== user.id) queryClient.clear();
  },
  applyRefresh: ({ token, expiresAtUtc, user }) => {
    const previous = get().user;
    set({ token, expiresAtUtc, user, status: "ready" });
    setSessionHint();
    if (previous && previous.id !== user.id) queryClient.clear();
  },
  setUser: (user) => {
    if (!get().token) return;
    set({ user });
  },
  logout: () => {
    set({ token: null, expiresAtUtc: null, user: null, status: "ready" });
    clearSessionHint();
    queryClient.clear();
  },
  markReady: () => {
    if (get().status !== "ready") set({ status: "ready" });
  },
  hasPermission: (permission) => get().user?.permissions.includes(permission) ?? false,
  hasAnyPermission: (permissions) => {
    if (permissions.length === 0) return true;
    const granted = get().user?.permissions;
    if (!granted) return false;
    return permissions.some((p) => granted.includes(p));
  },
  hasAllPermissions: (permissions) => {
    if (permissions.length === 0) return true;
    const granted = get().user?.permissions;
    if (!granted) return false;
    return permissions.every((p) => granted.includes(p));
  },
}));

/** `true` si hay token y ya vencio. */
export function isSessionExpired(): boolean {
  const { token, expiresAtUtc } = useAuthStore.getState();
  return expired(token, expiresAtUtc);
}

/** Milisegundos que le quedan a la sesion (0 si no hay o ya vencio). */
export function sessionMsRemaining(): number {
  const { token, expiresAtUtc } = useAuthStore.getState();
  if (!token) return 0;
  const ms = apiDateToMs(expiresAtUtc);
  if (ms === null) return Number.POSITIVE_INFINITY;
  return Math.max(0, ms - Date.now());
}
