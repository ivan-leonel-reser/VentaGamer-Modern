import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthStore } from "../features/auth/auth.store";
import { EmptyState } from "./ui/EmptyState";
import { Spinner } from "./ui/Spinner";

type Props = {
  /** Alcanza con tener UNO de estos permisos. */
  anyOf?: string[];
  /** Hay que tenerlos TODOS. */
  allOf?: string[];
  /**
   * Exigir sesion aunque no se pidan permisos. Default `true`
   * (si hay `anyOf`/`allOf` la sesion es obligatoria de todos modos).
   */
  requireAuth?: boolean;
  /** Que mostrar cuando falta permiso (default: EmptyState de acceso restringido). */
  fallback?: ReactNode;
  /** Si no se pasan children se renderiza el `<Outlet/>` (uso como layout route). */
  children?: ReactNode;
};

/**
 * Guard declarativo de rutas.
 *
 * - Mientras se recupera la sesion con la cookie de refresh (`status:
 *   "checking"`) muestra un spinner: antes de esperar, mandaba a /login a
 *   alguien que SI tenia sesion.
 * - Sin sesion redirige a `/login?return=<ruta actual>`.
 * - Con sesion pero sin permiso muestra el EmptyState de acceso restringido.
 *
 * Vive FUERA de la pagina: el early-return no cambia la cantidad de hooks
 * del componente hijo ("Rendered fewer hooks than expected").
 */
export function RequirePermission({
  anyOf,
  allOf,
  requireAuth = true,
  fallback,
  children,
}: Props) {
  const { t } = useTranslation();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const status = useAuthStore((s) => s.status);
  const hasAnyPermission = useAuthStore((s) => s.hasAnyPermission);
  const hasAllPermissions = useAuthStore((s) => s.hasAllPermissions);

  const needsAuth = requireAuth || !!anyOf?.length || !!allOf?.length;

  if (needsAuth && !user && status === "checking") {
    return (
      <div className="py-24 flex justify-center">
        <Spinner label={t("session.restoring")} />
      </div>
    );
  }

  if (needsAuth && !user) {
    const returnTo = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?return=${encodeURIComponent(returnTo)}`} replace />;
  }

  const granted =
    (!anyOf?.length || hasAnyPermission(anyOf)) && (!allOf?.length || hasAllPermissions(allOf));

  if (!granted) {
    if (fallback !== undefined) return <>{fallback}</>;
    const missing = [...(allOf ?? []), ...(anyOf ?? [])];
    return (
      <EmptyState
        icon="⊘"
        title={t("guard.restrictedTitle")}
        headingLevel={1}
        description={
          <>
            {t("guard.restrictedDescription")}
            {missing.length > 0 && (
              <>
                <br />
                <span className="font-mono text-[0.75rem] text-fg-muted">
                  {t("guard.requires", {
                    permissions: missing.join(allOf?.length ? " + " : " | "),
                  })}
                </span>
              </>
            )}
          </>
        }
        action={
          <Link to="/" className="btn btn-primary">
            <span aria-hidden>▶</span> {t("guard.backToCatalog")}
          </Link>
        }
      />
    );
  }

  return <>{children ?? <Outlet />}</>;
}
