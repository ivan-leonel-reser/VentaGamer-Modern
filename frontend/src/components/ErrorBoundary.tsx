import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { isChunkLoadError, reloadOnceForChunkError } from "../lib/chunkReload";
import { CrashScreen } from "./CrashScreen";

type Props = {
  children: ReactNode;
  /** Render alternativo. Si no se pasa, usa la pantalla de error tematica. */
  fallback?: (error: Error, reset: () => void) => ReactNode;
  onError?: (error: Error, info: ErrorInfo) => void;
};

type State = {
  error: Error | null;
};

/**
 * Boundary raiz: atrapa lo que se escape del router (providers, el propio
 * RouterProvider). Los errores de cada pantalla los atrapa el `errorElement`
 * de las rutas, que deja el Layout en pie.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary] render fallido", error, info.componentStack);
    if (isChunkLoadError(error)) reloadOnceForChunkError();
    this.props.onError?.(error, info);
  }

  reset = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback(error, this.reset);
    return <CrashScreen error={error} onRetry={this.reset} fullPage />;
  }
}
