import type { ReactNode } from "react";
import { toApiError } from "../../lib/api";

type Props = {
  /** Mensaje ya resuelto. Si falta, se deriva de `error`. */
  message?: ReactNode;
  /** Error crudo (axios / Error / unknown) — se formatea con `toApiError`. */
  error?: unknown;
  /** Prefijo del bloque. Default `ERR`. */
  tag?: string;
  onDismiss?: () => void;
  onRetry?: () => void;
  className?: string;
};

/**
 * Banner de error inline (el markup que estaba copiado en Cart, Admin,
 * AdminProducts y Maintenance). Para feedback efimero preferir `useToast()`.
 */
export function ErrorBanner({
  message,
  error,
  tag = "ERR",
  onDismiss,
  onRetry,
  className = "",
}: Props) {
  const text = message ?? (error !== undefined ? toApiError(error).message : null);
  if (!text) return null;

  return (
    <div
      role="alert"
      className={`border border-neon-red/60 bg-neon-red/5 px-4 py-2 font-mono text-xs text-neon-red flex items-center justify-between gap-3 ${className}`}
    >
      <span className="min-w-0 break-words">
        <span aria-hidden>[{tag}] </span>
        {text}
      </span>
      <span className="flex items-center gap-3 shrink-0">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="uppercase tracking-widest2 hover:text-neon-cyan transition-colors"
          >
            ↻ reintentar
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Descartar error"
            className="hover:text-fg transition-colors"
          >
            ✕
          </button>
        )}
      </span>
    </div>
  );
}
