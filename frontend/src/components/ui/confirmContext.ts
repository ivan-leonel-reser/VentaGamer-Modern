import { createContext, useContext } from "react";
import type { ReactNode } from "react";

export type ConfirmVariant = "default" | "danger";

export type ConfirmOptions = {
  title?: string;
  message?: ReactNode;
  /** Nombre del recurso afectado; se muestra destacado (ej. "PS5 Slim"). */
  resource?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ConfirmVariant;
};

export type ConfirmFn = (options: ConfirmOptions | string) => Promise<boolean>;

export const ConfirmContext = createContext<ConfirmFn | null>(null);

/** Fallback fuera del provider: no rompemos el flujo, caemos al nativo. */
const nativeConfirm: ConfirmFn = (input) => {
  console.warn("[ui] useConfirm() usado fuera de <ConfirmProvider>; cae a window.confirm.");
  const text = typeof input === "string" ? input : (input.title ?? "");
  return Promise.resolve(window.confirm(text));
};

/**
 * Confirmacion con promesa:
 *
 * ```tsx
 * const confirm = useConfirm();
 * const ok = await confirm({ title, resource: product.title, variant: "danger" });
 * if (!ok) return;
 * ```
 */
export function useConfirm(): ConfirmFn {
  return useContext(ConfirmContext) ?? nativeConfirm;
}
