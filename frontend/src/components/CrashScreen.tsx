import { useTranslation } from "react-i18next";
import { isChunkLoadError } from "../lib/chunkReload";
import { GlitchText } from "./ui/GlitchText";

type Props = {
  error: unknown;
  /** Re-render sin recargar (solo lo ofrece el ErrorBoundary raiz). */
  onRetry?: () => void;
  /** `true` ⇒ ocupa toda la pantalla (fuera del Layout). */
  fullPage?: boolean;
};

/**
 * Pantalla de error compartida por el ErrorBoundary raiz y el `errorElement`
 * del router. Distingue tres casos: sin conexion, version nueva desplegada
 * (chunk que ya no existe) y error de render generico.
 */
export function CrashScreen({ error, onRetry, fullPage = false }: Props) {
  const { t } = useTranslation();
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  const chunk = isChunkLoadError(error);
  const kind = offline ? "offline" : chunk ? "update" : "crash";
  const detail = error instanceof Error ? error.message : String(error ?? "");

  return (
    <div
      className={`${fullPage ? "min-h-dvh" : "py-16"} grid place-items-center text-center relative px-6`}
    >
      <div className="relative max-w-2xl animate-rise" role="alert">
        <div
          aria-hidden
          className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-red mb-4"
        >
          {t(`crash.${kind}.tag`)}
        </div>

        <div className="font-display font-black text-[6rem] md:text-[9rem] leading-none">
          <GlitchText className="text-neon-magenta text-glow-magenta">
            {kind === "offline" ? "OFF" : "500"}
          </GlitchText>
        </div>

        <h1 className="h-display text-3xl md:text-4xl mt-2">{t(`crash.${kind}.title`)}</h1>
        <p className="text-fg-muted text-lg mt-3 max-w-md mx-auto">
          {t(`crash.${kind}.description`)}
        </p>

        {kind === "crash" && detail && (
          <pre className="panel corners mt-6 px-4 py-3 text-left font-mono text-[0.75rem] text-neon-red overflow-x-auto whitespace-pre-wrap">
            {detail}
          </pre>
        )}

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {onRetry && kind === "crash" && (
            <button type="button" className="btn btn-primary" onClick={onRetry}>
              <span aria-hidden>↻</span> {t("common.retry")}
            </button>
          )}
          <button
            type="button"
            className={`btn ${kind === "crash" ? "btn-magenta" : "btn-primary"}`}
            onClick={() => window.location.reload()}
          >
            <span aria-hidden>⟳</span> {t("crash.reload")}
          </button>
          <a href="/" className="btn btn-ghost">
            <span aria-hidden>←</span> {t("crash.home")}
          </a>
        </div>
      </div>
    </div>
  );
}
