import { useEffect, useId, useRef } from "react";
import type { ReactNode, RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function focusableInside(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getClientRects().length > 0
  );
}

/**
 * Semantica de dialogo para overlays (Modal, Lightbox, ConfirmDialog):
 * - foco inicial adentro
 * - trap de Tab / Shift+Tab
 * - ESC cierra
 * - scroll del body bloqueado
 * - devolucion del foco al elemento que abrio el dialogo
 */
export function useDialogA11y(
  open: boolean,
  onClose: () => void,
  containerRef: RefObject<HTMLElement | null>,
  initialFocusRef?: RefObject<HTMLElement | null>
) {
  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const container = containerRef.current;

    const initial =
      initialFocusRef?.current ?? focusableInside(container)[0] ?? container;
    initial?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;

      const focusables = focusableInside(containerRef.current);
      if (focusables.length === 0) {
        event.preventDefault();
        containerRef.current?.focus({ preventScroll: true });
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (event.shiftKey && (active === first || !containerRef.current?.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.({ preventScroll: true });
    };
  }, [open, onClose, containerRef, initialFocusRef]);
}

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
}: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = `modal-title-${useId()}`;

  useDialogA11y(open, onClose, panelRef, initialFocusRef);

  if (!open) return null;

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
        } max-h-[90vh] flex flex-col outline-none`}
      >
        <header className="px-6 py-4 border-b border-line flex items-center justify-between gap-4">
          <h2 id={titleId} className={`h-display text-lg ${accentClass[accent]}`}>
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-fg-muted hover:text-neon-magenta font-mono text-sm shrink-0"
            aria-label="Cerrar"
          >
            [ESC] ✕
          </button>
        </header>
        <div className="px-6 py-5 overflow-y-auto flex-1">{children}</div>
        {footer && (
          <footer className="px-6 py-4 border-t border-line flex flex-wrap justify-end gap-2 bg-ink-900/60">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
