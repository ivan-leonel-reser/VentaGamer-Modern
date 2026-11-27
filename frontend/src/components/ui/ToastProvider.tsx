import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Toast } from "./Toast";
import type { ToastTone } from "./Toast";
import { ToastContext } from "./toastContext";
import type { ToastApi, ToastOptions } from "./toastContext";

type ToastItem = {
  id: number;
  tone: ToastTone;
  message: ReactNode;
  title?: string;
  leaving: boolean;
};

const DEFAULT_DURATION = 4_000;
const ERROR_DURATION = 6_000;
const EXIT_MS = 220;

/**
 * Cola de notificaciones global con DOS live regions:
 * - `role="status"` (polite) para exito / info;
 * - `role="alert"` (assertive) para errores, que interrumpen al lector.
 * Ambas existen siempre en el DOM: una region que aparece junto con su
 * contenido no se anuncia en varios lectores.
 */
export function ToastProvider({ children, max = 4 }: { children: ReactNode; max?: number }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<number, number>());
  const seq = useRef(0);
  const maxRef = useRef(max);
  useEffect(() => {
    maxRef.current = max;
  }, [max]);

  const clearTimer = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const remove = useCallback(
    (id: number) => {
      clearTimer(id);
      setItems((prev) => prev.filter((item) => item.id !== id));
    },
    [clearTimer]
  );

  const dismiss = useCallback(
    (id: number) => {
      clearTimer(id);
      setItems((prev) => prev.map((item) => (item.id === id ? { ...item, leaving: true } : item)));
      const timer = window.setTimeout(() => remove(id), EXIT_MS);
      timers.current.set(id, timer);
    },
    [clearTimer, remove]
  );

  const push = useCallback(
    (message: ReactNode, options: ToastOptions = {}) => {
      const tone = options.tone ?? "info";
      const duration = options.duration ?? (tone === "error" ? ERROR_DURATION : DEFAULT_DURATION);
      seq.current += 1;
      const id = seq.current;

      setItems((prev) => {
        const next = [...prev, { id, tone, message, title: options.title, leaving: false }];
        // Si se pasa del maximo, tiramos los mas viejos.
        const overflow = next.length - maxRef.current;
        if (overflow > 0) {
          for (const dropped of next.slice(0, overflow)) clearTimer(dropped.id);
          return next.slice(overflow);
        }
        return next;
      });

      if (duration > 0) {
        const timer = window.setTimeout(() => dismiss(id), duration);
        timers.current.set(id, timer);
      }
      return id;
    },
    [clearTimer, dismiss]
  );

  const clear = useCallback(() => {
    for (const timer of timers.current.values()) window.clearTimeout(timer);
    timers.current.clear();
    setItems([]);
  }, []);

  // Limpieza de timers al desmontar.
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) window.clearTimeout(timer);
      pending.clear();
    };
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      push,
      success: (message, options) => push(message, { ...options, tone: "success" }),
      error: (message, options) => push(message, { ...options, tone: "error" }),
      info: (message, options) => push(message, { ...options, tone: "info" }),
      dismiss,
      clear,
    }),
    [push, dismiss, clear]
  );

  const render = (item: ToastItem) => (
    <div key={item.id} className="pointer-events-auto">
      <Toast
        tone={item.tone}
        title={item.title}
        message={item.message}
        leaving={item.leaving}
        onDismiss={() => dismiss(item.id)}
      />
    </div>
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {/* bottom-24: el boton flotante del chat vive en bottom-6 right-6. */}
      <div className="fixed bottom-24 right-4 sm:right-6 z-[70] flex flex-col items-end gap-2 pointer-events-none">
        <div role="alert" aria-live="assertive" className="flex flex-col items-end gap-2">
          {items.filter((i) => i.tone === "error").map(render)}
        </div>
        <div role="status" aria-live="polite" className="flex flex-col items-end gap-2">
          {items.filter((i) => i.tone !== "error").map(render)}
        </div>
      </div>
    </ToastContext.Provider>
  );
}
