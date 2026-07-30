import type { ReactNode } from "react";

export type ToastTone = "success" | "error" | "info";

type Props = {
  tone?: ToastTone;
  message: ReactNode;
  /** Titulo opcional arriba del mensaje. */
  title?: string;
  /**
   * `true` (default) ⇒ se posiciona solo, fijo abajo a la derecha
   * POR ENCIMA del boton flotante del chat GG (`bottom-24`).
   * El `ToastProvider` lo renderiza con `floating={false}` porque el
   * contenedor de la cola ya se encarga de la posicion.
   */
  floating?: boolean;
  /** Marca la animacion de salida (la maneja el provider). */
  leaving?: boolean;
  onDismiss?: () => void;
  className?: string;
};

const toneStyles: Record<
  ToastTone,
  { tag: string; text: string; border: string; shadow: string }
> = {
  success: {
    tag: "[OK]",
    text: "text-neon-green",
    border: "rgba(57,255,122,0.5)",
    shadow: "0 0 28px -4px rgba(57,255,122,0.55)",
  },
  error: {
    tag: "[ERR]",
    text: "text-neon-red",
    border: "rgba(255,59,107,0.55)",
    shadow: "0 0 28px -4px rgba(255,59,107,0.55)",
  },
  info: {
    tag: "[INF]",
    text: "text-neon-cyan",
    border: "rgba(0,240,255,0.5)",
    shadow: "0 0 28px -4px rgba(0,240,255,0.5)",
  },
};

export function Toast({
  tone = "info",
  message,
  title,
  floating = true,
  leaving = false,
  onDismiss,
  className = "",
}: Props) {
  const style = toneStyles[tone];

  return (
    <div
      role="status"
      aria-live="polite"
      className={`panel corners px-4 py-3 min-w-[280px] max-w-[min(92vw,26rem)] flex items-start gap-3 ${
        leaving ? "toast-leave" : "toast-enter"
      } ${floating ? "fixed bottom-24 right-6 z-[70]" : ""} ${className}`}
      style={{ borderColor: style.border, boxShadow: style.shadow }}
    >
      <span
        aria-hidden
        className={`font-mono text-xs uppercase tracking-widest2 pt-0.5 shrink-0 ${style.text}`}
      >
        {style.tag}
      </span>
      <div className="min-w-0 flex-1">
        {title && (
          <div className="font-display text-[0.72rem] uppercase tracking-widest2 text-fg mb-0.5">
            {title}
          </div>
        )}
        <div className="text-sm font-medium break-words">{message}</div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Cerrar notificacion"
          className="shrink-0 font-mono text-xs text-fg-muted hover:text-neon-magenta transition-colors"
        >
          ✕
        </button>
      )}
    </div>
  );
}
