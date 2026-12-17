import { useCallback, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./Button";
import { ConfirmContext } from "./confirmContext";
import type { ConfirmFn, ConfirmOptions } from "./confirmContext";
import { Modal } from "./Modal";

type ConfirmDialogProps = ConfirmOptions & {
  open: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/**
 * Dialogo de confirmacion controlado (reemplaza al `confirm()` nativo).
 * Para el 90% de los casos conviene el hook `useConfirm()`.
 */
export function ConfirmDialog({
  open,
  title,
  message,
  resource,
  confirmLabel,
  cancelLabel,
  variant = "default",
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  // Boton nativo (mismas clases del design system) para poder tomarle el ref
  // y darle el foco inicial: nunca arrancamos con el foco en el destructivo.
  const cancelRef = useRef<HTMLButtonElement>(null);
  const danger = variant === "danger";

  return (
    <Modal
      open={open}
      title={title ?? t("common.confirm.title")}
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
            {cancelLabel ?? t("common.cancel")}
          </button>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} loading={loading}>
            {confirmLabel ?? t("common.confirm.confirm")}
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
          {danger ? t("common.confirm.dangerTag") : t("common.confirm.tag")}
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
          {message ?? (danger ? t("common.confirm.dangerMessage") : t("common.confirm.message"))}
        </div>
      </div>
    </Modal>
  );
}

/** Provider del hook `useConfirm()` (ver `confirmContext.ts`). */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((input) => {
    const normalized: ConfirmOptions = typeof input === "string" ? { message: input } : input;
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
