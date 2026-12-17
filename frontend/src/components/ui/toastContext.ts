import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import type { ToastTone } from "./Toast";

export type ToastOptions = {
  tone?: ToastTone;
  title?: string;
  /** ms hasta el auto-dismiss. `0` ⇒ queda hasta que lo cierren. */
  duration?: number;
};

export type ToastApi = {
  /** Empuja un toast generico. Devuelve el id (sirve para `dismiss`). */
  push: (message: ReactNode, options?: ToastOptions) => number;
  success: (message: ReactNode, options?: Omit<ToastOptions, "tone">) => number;
  error: (message: ReactNode, options?: Omit<ToastOptions, "tone">) => number;
  info: (message: ReactNode, options?: Omit<ToastOptions, "tone">) => number;
  dismiss: (id: number) => void;
  clear: () => void;
};

export const ToastContext = createContext<ToastApi | null>(null);

function warnMissingProvider(message: ReactNode): number {
  console.warn("[ui] useToast() usado fuera de <ToastProvider>; toast ignorado:", message);
  return -1;
}

/** Fallback silencioso: nunca rompe la pagina por falta de provider. */
const noopApi: ToastApi = {
  push: warnMissingProvider,
  success: warnMissingProvider,
  error: warnMissingProvider,
  info: warnMissingProvider,
  dismiss: () => undefined,
  clear: () => undefined,
};

/**
 * Cola de notificaciones global.
 *
 * ```tsx
 * const toast = useToast();
 * toast.success(t("adminProducts.toast.created"));
 * toast.error(toErrorMessage(err));
 * ```
 */
export function useToast(): ToastApi {
  return useContext(ToastContext) ?? noopApi;
}
