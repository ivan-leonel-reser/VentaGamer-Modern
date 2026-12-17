import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatTime } from "../../lib/format";
import type { AiAction } from "./ai.types";
import { formatCountdown, secondsLeft } from "./aiActions";

/** Reloj que avanza cada `intervalMs` solo mientras `active`. */
function useNow(active: boolean, intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [active, intervalMs]);
  return now;
}

type Props = {
  action: AiAction;
  onConfirm: (action: AiAction) => void;
  onReject: (action: AiAction) => void;
  onDismiss: (action: AiAction) => void;
  /** Que esta en vuelo PARA ESTA tarjeta. */
  busy: "confirm" | "reject" | null;
  /** Hay otra operacion en vuelo (deshabilita sin spinner). */
  locked?: boolean;
  /** Sin `cart.use` el servidor rechaza la confirmacion. */
  canConfirm?: boolean;
};

/**
 * Tarjeta de una propuesta del asistente: el resumen (armado por el
 * servidor, tal cual), Confirmar / Rechazar y la cuenta regresiva.
 *
 * a11y: la cuenta regresiva visible va con `aria-hidden` (anunciar cada
 * segundo seria insoportable); al lector se le da la hora de vencimiento.
 * Al vencer, los botones se deshabilitan y queda "Vencida".
 */
export function AiActionCard({ action, onConfirm, onReject, onDismiss, busy, locked = false, canConfirm = true }: Props) {
  const { t } = useTranslation();
  const summaryId = useId();
  const hintId = useId();
  const [expiredAtMount] = useState(() => secondsLeft(action.expiresAtUtc, Date.now()) <= 0);
  const now = useNow(!expiredAtMount);
  const left = secondsLeft(action.expiresAtUtc, now);
  const expired = left <= 0;
  const disabled = expired || locked || busy !== null;
  const urgent = !expired && left <= 60;
  const kindLabel = action.kind === "cart.add" ? t("chat.actions.kind.cartAdd") : t("chat.actions.kind.other");

  return (
    <article
      aria-labelledby={summaryId}
      aria-describedby={hintId}
      aria-busy={busy !== null || undefined}
      data-testid="ai-action-card"
      className={`rounded-lg border p-3 text-sm space-y-2 ${
        expired ? "border-line bg-ink-700/30 opacity-80" : "border-neon-magenta/60 bg-neon-magenta/10 shadow-glow-magenta"
      }`}
    >
      <div className="flex items-center justify-between gap-2 font-mono text-[0.65rem] uppercase tracking-widest2">
        <span className="text-neon-magenta">
          <span aria-hidden>⚡ </span>
          {t("chat.actions.eyebrow")} · {kindLabel}
        </span>
        {expired ? (
          <span className="text-neon-red">{t("chat.actions.expired")}</span>
        ) : (
          <span aria-hidden className={`tabular-nums ${urgent ? "text-neon-yellow" : "text-fg-muted"}`}>
            {t("chat.actions.expiresIn", { time: formatCountdown(left) })}
          </span>
        )}
      </div>

      <p id={summaryId} className="text-fg font-semibold break-words">
        {action.summary}
      </p>

      <p id={hintId} className="text-xs text-fg-muted">
        {expired ? (
          t("chat.actions.expiredHint")
        ) : (
          <>
            {t("chat.actions.explain")}{" "}
            <span className="sr-only">{t("chat.actions.expiresAt", { time: formatTime(action.expiresAtUtc) })}</span>
          </>
        )}
        {!expired && !canConfirm && <span className="block mt-1 text-neon-yellow">{t("chat.actions.needsCart")}</span>}
      </p>

      <div className="flex flex-wrap gap-2 pt-1">
        {expired ? (
          <button
            type="button"
            onClick={() => onDismiss(action)}
            aria-label={t("chat.actions.dismissAria", { summary: action.summary })}
            className="min-h-[32px] px-3 py-1 rounded border border-line font-mono text-[0.7rem] uppercase tracking-widest2 text-fg-muted hover:text-neon-cyan hover:border-neon-cyan"
          >
            {t("chat.actions.dismiss")}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onConfirm(action)}
              disabled={disabled || !canConfirm}
              aria-label={t("chat.actions.confirmAria", { summary: action.summary })}
              className="min-h-[32px] px-3 py-1 rounded bg-neon-cyan text-ink-900 font-display font-bold text-xs uppercase tracking-widest2 disabled:opacity-40 hover:shadow-glow-cyan"
            >
              {busy === "confirm" ? t("chat.actions.confirming") : t("chat.actions.confirm")}
            </button>
            <button
              type="button"
              onClick={() => onReject(action)}
              disabled={disabled}
              aria-label={t("chat.actions.rejectAria", { summary: action.summary })}
              className="min-h-[32px] px-3 py-1 rounded border border-neon-red/60 text-neon-red font-display font-bold text-xs uppercase tracking-widest2 disabled:opacity-40 hover:bg-neon-red/10"
            >
              {busy === "reject" ? t("chat.actions.rejecting") : t("chat.actions.reject")}
            </button>
          </>
        )}
      </div>
    </article>
  );
}
