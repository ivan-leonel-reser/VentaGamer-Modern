import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * Preferencias de UI del dispositivo (mejora 1.10).
 *
 * Antes `/config` tenía cuatro controles que eran `useState` sueltos y un
 * botón "Guardar preferencias" sin `onClick`: prometían cosas que no pasaban.
 * Ahora todo se persiste en localStorage y se aplica de verdad:
 *
 * - `theme`      → `html[data-theme]` re-mapea las CSS vars de acento
 * - `scanlines`  → `html[data-scanlines]` apaga el overlay CRT
 * - `reduceMotion` → `html[data-reduce-motion]` (el CSS ya estaba listo)
 * - `autoRefresh`  → `refetchInterval` en bitácora y pedidos
 */
export type ThemeId = "cyber" | "synthwave" | "void";

export const THEMES: { id: ThemeId; label: string; icon: string; hint: string }[] = [
  { id: "cyber", label: "CYBER", icon: "▣", hint: "cyan · magenta" },
  { id: "synthwave", label: "SYNTHWAVE", icon: "◈", hint: "rosa · ámbar" },
  { id: "void", label: "VOID", icon: "●", hint: "acero · violeta" },
];

/** Cada cuánto refetchea la UI con `autoRefresh` encendido. */
export const AUTO_REFRESH_MS = 30_000;

export type Preferences = {
  theme: ThemeId;
  scanlines: boolean;
  reduceMotion: boolean;
  autoRefresh: boolean;
};

export const DEFAULT_PREFERENCES: Preferences = {
  theme: "cyber",
  scanlines: true,
  reduceMotion: false,
  autoRefresh: false,
};

type PreferencesState = Preferences & {
  set: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
  reset: () => void;
};

export const PREFERENCES_STORAGE_KEY = "ventagamer.prefs";

/** Escribe los data-attributes en `<html>`. Es lo único que ve el CSS. */
export function applyPreferences(prefs: Preferences): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = prefs.theme;
  root.dataset.scanlines = String(prefs.scanlines);
  root.dataset.reduceMotion = String(prefs.reduceMotion);
}

function pick(state: PreferencesState): Preferences {
  return {
    theme: state.theme,
    scanlines: state.scanlines,
    reduceMotion: state.reduceMotion,
    autoRefresh: state.autoRefresh,
  };
}

export const usePreferences = create<PreferencesState>()(
  persist(
    (set, get) => ({
      ...DEFAULT_PREFERENCES,
      set: (key, value) => {
        set({ [key]: value } as Pick<Preferences, typeof key>);
        applyPreferences(pick(get()));
      },
      reset: () => {
        set(DEFAULT_PREFERENCES);
        applyPreferences(DEFAULT_PREFERENCES);
      },
    }),
    {
      name: PREFERENCES_STORAGE_KEY,
      partialize: pick,
      // Aplicamos apenas rehidrata: sin esto el tema volvía al default en cada F5.
      onRehydrateStorage: () => (state) => {
        applyPreferences(state ? pick(state) : DEFAULT_PREFERENCES);
      },
    }
  )
);

// Primera pintada (por si no hay nada persistido o el storage está bloqueado).
applyPreferences(pick(usePreferences.getState()));

/** `refetchInterval` listo para pasarle a `useQuery`. */
export function useAutoRefreshInterval(): number | false {
  return usePreferences((s) => (s.autoRefresh ? AUTO_REFRESH_MS : false));
}
