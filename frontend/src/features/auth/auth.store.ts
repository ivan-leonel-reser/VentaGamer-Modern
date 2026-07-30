import { create } from "zustand";
import { persist } from "zustand/middleware";
import { apiDateToMs } from "../../lib/format";
import { queryClient } from "../../lib/queryClient";
import type { Session, UserInfo } from "./auth.types";

/** Margen de seguridad: damos por vencida la sesion 5s antes del corte real. */
const EXPIRY_SKEW_MS = 5_000;

export const AUTH_STORAGE_KEY = "ventagamer.auth";

type AuthState = {
  token: string | null;
  expiresAtUtc: string | null;
  user: UserInfo | null;
  setSession: (data: Session) => void;
  logout: () => void;
  hasPermission: (permission: string) => boolean;
  hasAnyPermission: (permissions: string[]) => boolean;
  hasAllPermissions: (permissions: string[]) => boolean;
};

type PersistedAuth = Pick<AuthState, "token" | "expiresAtUtc" | "user">;

/** ¿El token con este vencimiento ya expiro? (sin token ⇒ false) */
function expired(token: string | null, expiresAtUtc: string | null): boolean {
  if (!token) return false;
  const ms = apiDateToMs(expiresAtUtc);
  if (ms === null) return false; // sin dato confiable no deslogueamos de prepo
  return ms - EXPIRY_SKEW_MS <= Date.now();
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      expiresAtUtc: null,
      user: null,
      setSession: ({ token, expiresAtUtc, user }) => {
        set({ token, expiresAtUtc, user });
        // Bug M5: la cache del usuario anterior no puede sobrevivir al login.
        queryClient.clear();
      },
      logout: () => {
        set({ token: null, expiresAtUtc: null, user: null });
        queryClient.clear();
      },
      hasPermission: (permission) =>
        get().user?.permissions.includes(permission) ?? false,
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
    }),
    {
      name: AUTH_STORAGE_KEY,
      partialize: (state): PersistedAuth => ({
        token: state.token,
        expiresAtUtc: state.expiresAtUtc,
        user: state.user,
      }),
      /**
       * Bug M4 (parte 1): descartamos la sesion vencida DURANTE la hidratacion,
       * antes del primer render, para que la UI nunca muestre el nav completo
       * de un usuario con token muerto.
       */
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<PersistedAuth>;
        const token = saved.token ?? null;
        const expiresAtUtc = saved.expiresAtUtc ?? null;
        if (expired(token, expiresAtUtc)) {
          return { ...current, token: null, expiresAtUtc: null, user: null };
        }
        return { ...current, ...saved };
      },
      // Red de seguridad por si `merge` no corrio (storage custom, versionado...).
      onRehydrateStorage: () => (state, error) => {
        if (error) {
          console.error("[auth] error rehidratando la sesion", error);
          return;
        }
        if (!state) return;
        if (expired(state.token, state.expiresAtUtc)) state.logout();
      },
    }
  )
);

/** `true` si hay token y ya vencio. Lo usa el interceptor de `lib/api.ts`. */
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
