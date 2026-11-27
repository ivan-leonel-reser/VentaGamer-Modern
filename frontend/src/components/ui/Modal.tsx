import { isValidElement, useId, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { ErrorBanner } from "./ErrorBanner";
import { useDialogA11y } from "./useDialogA11y";

type Props = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg";
  /** Elemento que recibe el foco al abrir (default: el primero enfocable). */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Click en el fondo cierra. Default `true`. */
  closeOnBackdrop?: boolean;
  /** Acento del titulo. */
  accent?: "cyan" | "magenta" | "red";
  /**
   * Error de la operacion del dialogo (mutacion fallida). Se muestra DENTRO
   * del modal, arriba del contenido: antes los errores quedaban detras del
   * overlay y el usuario no veia por que no pasaba nada. Acepta texto o el
   * error crudo (se formatea con `toApiError`) o JSX ya armado.
   */
  error?: unknown;
  /** Si se pasa, el banner de error tiene boton para descartarlo. */
  onDismissError?: () => void;
};

const accentClass: Record<NonNullable<Props["accent"]>, string> = {
  cyan: "text-neon-cyan",
  magenta: "text-neon-magenta",
  red: "text-neon-red",
};

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  size = "md",
  initialFocusRef,
  closeOnBackdrop = true,
  accent = "cyan",
  error,
  onDismissError,
}: Props) {
  const { t } = useTranslation();
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = `modal-title-${useId()}`;

  useDialogA11y(open, onClose, panelRef, initialFocusRef);

  if (!open) return null;

  const hasError = error !== undefined && error !== null && error !== false && error !== "";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink-900/80 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`panel corners panel-glow w-full ${
          size === "lg" ? "max-w-3xl" : "max-w-xl"
        } max-h-[90dvh] flex flex-col outline-none`}
      >
        <header className="px-6 py-4 border-b border-line flex items-center justify-between gap-4">
          <h2 id={titleId} className={`h-display text-lg ${accentClass[accent]}`}>
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[24px] text-fg-muted hover:text-neon-magenta font-mono text-sm shrink-0"
          >
            {/* Nombre desde el contenido ("Cerrar (Esc)"): incluye la tecla que
                se ve, para quien maneja la pagina por voz (WCAG 2.5.3). */}
            <span aria-hidden>[ESC] ✕</span>
            <span className="sr-only">{t("common.closeWithEsc")}</span>
          </button>
        </header>
        <div className="px-6 py-5 overflow-y-auto flex-1 space-y-4">
          {hasError && (
            <ErrorBanner
              message={typeof error === "string" || isValidElement(error) ? (error as ReactNode) : undefined}
              error={typeof error === "string" || isValidElement(error) ? undefined : error}
              onDismiss={onDismissError}
            />
          )}
          <div>{children}</div>
        </div>
        {footer && (
          <footer className="px-6 py-4 border-t border-line flex flex-wrap justify-end gap-2 bg-ink-900/60">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
