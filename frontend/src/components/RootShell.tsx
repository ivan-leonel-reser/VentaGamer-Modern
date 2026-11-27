import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Outlet, useLocation, useNavigate, useNavigation } from "react-router-dom";
import { useLiveUpdates } from "../features/live/useLiveUpdates";
import { useSessionKeeper } from "../features/auth/useSessionKeeper";
import { onSessionEnded } from "../lib/api";
import type { SessionEndedReason } from "../lib/api";
import { ConfirmProvider } from "./ui/ConfirmDialog";
import { ToastProvider } from "./ui/ToastProvider";
import { useToast } from "./ui/toastContext";
import { RouteEffects } from "./RouteEffects";
import { PwaUpdatePrompt } from "./PwaUpdatePrompt";

/** Rutas publicas donde un fin de sesion no tiene por que mandarte a /login. */
const AUTH_PAGES = ["/login", "/register", "/password-reset"];

/** Escucha los fines de sesion del interceptor: toast + redirect a /login. */
function SessionWatcher() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  useSessionKeeper();
  // Una sola conexion a /hubs/live por pestana (stock, avisos, pedidos).
  useLiveUpdates();

  // Ref para no re-suscribir el listener en cada navegacion.
  const locationRef = useRef(location);
  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  const handleSessionEnded = useCallback(
    (reason: SessionEndedReason) => {
      const { pathname, search } = locationRef.current;
      // Ya estas en /login (o registrandote): ni toast ni redirect en loop.
      if (AUTH_PAGES.includes(pathname)) return;
      toast.error(t(reason === "expired" ? "session.expired" : "session.revoked"), {
        title: t("session.title"),
      });
      navigate(`/login?return=${encodeURIComponent(`${pathname}${search}`)}`, { replace: true });
    },
    [navigate, toast, t]
  );

  useEffect(() => onSessionEnded(handleSessionEnded), [handleSessionEnded]);

  return null;
}

/**
 * Barra fina arriba mientras el router baja el chunk de la proxima pantalla
 * (rutas `lazy`): la pantalla actual sigue visible y no hay salto en blanco.
 */
function NavigationProgress() {
  const navigation = useNavigation();
  if (navigation.state === "idle") return null;
  return (
    <div
      aria-hidden
      className="fixed top-0 inset-x-0 z-[90] h-0.5 bg-neon-cyan shadow-[0_0_8px_rgba(0,240,255,0.8)] animate-pulse"
    />
  );
}

/** Raiz del router: providers que necesitan estar DENTRO del router. */
export function RootShell() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <SessionWatcher />
        <RouteEffects />
        <NavigationProgress />
        <PwaUpdatePrompt />
        <Outlet />
      </ConfirmProvider>
    </ToastProvider>
  );
}
