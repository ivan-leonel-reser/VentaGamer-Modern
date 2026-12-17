import { useEffect } from "react";
import { isRouteErrorResponse, useRouteError } from "react-router-dom";
import { isChunkLoadError, reloadOnceForChunkError } from "../lib/chunkReload";
import { CrashScreen } from "./CrashScreen";
import { NotFoundPage } from "../routes/NotFoundPage";

/**
 * `errorElement` del router. Va en una ruta sin path DEBAJO del Layout, asi
 * un error de render en una pantalla no se lleva puesto el header ni el nav.
 * Ante un chunk que no existe (deploy nuevo) recarga una sola vez.
 */
export function RouteErrorPage({ fullPage = false }: { fullPage?: boolean }) {
  const error = useRouteError();
  const chunk = isChunkLoadError(error);

  useEffect(() => {
    if (chunk) reloadOnceForChunkError();
    else console.error("[router] error de ruta", error);
  }, [chunk, error]);

  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;
  return <CrashScreen error={error} fullPage={fullPage} />;
}
