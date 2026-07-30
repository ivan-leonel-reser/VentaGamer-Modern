import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { GlitchText } from "./ui/GlitchText";

type Props = {
  children: ReactNode;
  /** Render alternativo. Si no se pasa, usa la pantalla 500 tematica. */
  fallback?: (error: Error, reset: () => void) => ReactNode;
  onError?: (error: Error, info: ErrorInfo) => void;
};

type State = {
  error: Error | null;
};

/**
 * Boundary raiz (mejora 5.1): antes cualquier excepcion de render dejaba
 * la app en pantalla blanca — no habia un solo ErrorBoundary en `src/`.
 * Va por FUERA del router, asi que los enlaces son `<a>` normales.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary] render fallido", error, info.componentStack);
    this.props.onError?.(error, info);
  }

  reset = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback(error, this.reset);

    return (
      <div className="min-h-screen grid place-items-center text-center relative px-6 py-16">
        <div
          aria-hidden
          className="absolute inset-0 bg-grid-strong opacity-25 pointer-events-none"
          style={{ backgroundSize: "32px 32px" }}
        />
        <div
          aria-hidden
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              "radial-gradient(ellipse at center, rgba(255,59,107,0.18) 0%, transparent 60%)",
          }}
        />

        <div className="relative max-w-2xl animate-rise" role="alert">
          <div className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-red mb-4 animate-glow-pulse">
            [ ERROR · 0x0500 · RUNTIME_FAULT ]
          </div>

          <div className="font-display font-black text-[7rem] md:text-[11rem] leading-none">
            <GlitchText className="text-neon-magenta text-glow-magenta">500</GlitchText>
          </div>

          <h1 className="h-display text-3xl md:text-4xl mt-2">
            Se colgó la partida
          </h1>
          <p className="text-fg-muted text-lg mt-3 max-w-md mx-auto">
            Algo explotó del lado del cliente. Podés reintentar el render o
            volver al catálogo.
          </p>

          <pre className="panel corners mt-6 px-4 py-3 text-left font-mono text-[0.7rem] text-neon-red overflow-x-auto">
            {error.message || "Error desconocido"}
          </pre>

          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <button type="button" className="btn btn-primary" onClick={this.reset}>
              ↻ Reintentar
            </button>
            <a href="/" className="btn btn-ghost">
              ← Volver al catálogo
            </a>
            <button
              type="button"
              className="btn btn-magenta"
              onClick={() => window.location.reload()}
            >
              ⟳ Recargar app
            </button>
          </div>

          <div className="mt-12 font-mono text-[0.6rem] uppercase tracking-widest2 text-fg-dim">
            stack volcado a la consola · SYS_LOG entry created
          </div>
        </div>
      </div>
    );
  }
}
