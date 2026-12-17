import { useEffect, useRef } from "react";
import type { RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function focusableInside(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.getClientRects().length > 0
  );
}

/** Dialogos abiertos, en orden: solo el de arriba de la pila reacciona a ESC/Tab. */
const dialogStack: symbol[] = [];
/** `overflow` del body antes de abrir el primer dialogo de la pila. */
let savedOverflow = "";

/**
 * Semantica de dialogo para overlays (Modal, Lightbox, ConfirmDialog):
 * - foco inicial adentro
 * - trap de Tab / Shift+Tab
 * - ESC cierra (solo el dialogo de mas arriba si hay varios apilados)
 * - scroll del body bloqueado
 * - devolucion del foco al elemento que abrio el dialogo
 *
 * `onClose` se lee por ref: antes era dependencia del efecto y, como los
 * padres pasan una arrow nueva en cada render, el efecto se desmontaba y
 * remontaba en cada tecla — el foco saltaba al primer control y se perdia
 * el "elemento que abrio el dialogo".
 */
export function useDialogA11y(
  open: boolean,
  onClose: () => void,
  containerRef: RefObject<HTMLElement | null>,
  initialFocusRef?: RefObject<HTMLElement | null>
) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    const id = Symbol("dialog");
    dialogStack.push(id);
    const isTop = () => dialogStack[dialogStack.length - 1] === id;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const container = containerRef.current;

    const initial = initialFocusRef?.current ?? focusableInside(container)[0] ?? container;
    initial?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTop()) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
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
      const inside = !!containerRef.current?.contains(active);

      if (event.shiftKey && (active === first || !inside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !inside)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    if (dialogStack.length === 1) savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      const index = dialogStack.indexOf(id);
      if (index >= 0) dialogStack.splice(index, 1);
      if (dialogStack.length === 0) document.body.style.overflow = savedOverflow;
      // Devolvemos el foco solo si el disparador sigue en el documento.
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
    };
  }, [open, containerRef, initialFocusRef]);
}
