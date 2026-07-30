import { createContext, useCallback, useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button } from "./Button";
import { Modal } from "./Modal";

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

type ConfirmDialogProps = ConfirmOptions & {
  open: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

const DEFAULT_TITLE = "¿Confirmás la operación?";
const DEFAULT_CONFIRM = "▶ Confirmar";
const DEFAULT_CANCEL = "Cancelar";

/**
 * Dialogo de confirmacion controlado (reemplaza al `confirm()` nativo).
 * Para el 90% de los casos conviene el hook `useConfirm()`.
 */
export function ConfirmDialog({
  open,
  title = DEFAULT_TITLE,
  message,
  resource,
  confirmLabel = DEFAULT_CONFIRM,
  cancelLabel = DEFAULT_CANCEL,
  variant = "default",
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  // Boton nativo (mismas clases del design system) para poder tomarle el ref
  // y darle el foco inicial: nunca arrancamos con el foco en el destructivo.
  const cancelRef = useRef<HTMLButtonElement>(null);
  const danger = variant === "danger";

  return (
    <Modal
      open={open}
      title={title}
      onClose={onCancel}
      accent={danger ? "red" : "cyan"}
      initialFocusRef={cancelRef}
      closeOnBackdrop={!loading}
      footer={
        <>
          <button
            ref={cancelRef}
            type="button"
            className="btn btn-ghost"
            onClick={onCancel}
            disabled={loading}
          >
            {cancelLabel}
          </button>
          <Button
            variant={danger ? "danger" : "primary"}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div
          aria-hidden
          className={`font-mono text-[0.65rem] uppercase tracking-widest2 ${
            danger ? "text-neon-red" : "text-neon-cyan"
          }`}
        >
          {danger ? "// ACCION_DESTRUCTIVA" : "// CONFIRMACION_REQUERIDA"}
        </div>

        {resource && (
          <div
            className={`panel px-4 py-3 font-display text-lg break-words ${
              danger ? "text-neon-red" : "text-neon-cyan"
            }`}
          >
            {resource}
          </div>
        )}

        <div className="text-sm text-fg-muted leading-relaxed">
          {message ??
            (danger
              ? "Esta operación no se puede deshacer."
              : "Revisá los datos antes de continuar.")}
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ *
 * Provider + hook con promesa
 * ------------------------------------------------------------------ */

type ConfirmFn = (options: ConfirmOptions | string) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

/** Fallback fuera del provider: no rompemos el flujo, caemos al nativo. */
const nativeConfirm: ConfirmFn = (input) => {
  console.warn("[ui] useConfirm() usado fuera de <ConfirmProvider>; cae a window.confirm.");
  const text = typeof input === "string" ? input : input.title ?? DEFAULT_TITLE;
  return Promise.resolve(window.confirm(text));
};

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((input) => {
    const normalized: ConfirmOptions =
      typeof input === "string" ? { message: input } : input;
    return new Promise<boolean>((resolve) => {
      // Si habia otra confirmacion abierta, la resolvemos en falso.
      resolverRef.current?.(false);
      resolverRef.current = resolve;
      setOptions(normalized);
    });
  }, []);

  const settle = useCallback((value: boolean) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setOptions(null);
    resolve?.(value);
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ConfirmDialog
        open={options !== null}
        {...(options ?? {})}
        onConfirm={() => settle(true)}
        onCancel={() => settle(false)}
      />
    </ConfirmContext.Provider>
  );
}

/**
 * Confirmacion con promesa:
 *
 * ```tsx
 * const confirm = useConfirm();
 * const ok = await confirm({
 *   title: "Eliminar producto",
 *   resource: product.title,
 *   confirmLabel: "▶ Eliminar",
 *   variant: "danger",
 * });
 * if (!ok) return;
 * ```
 */
export function useConfirm(): ConfirmFn {
  return useContext(ConfirmContext) ?? nativeConfirm;
}
