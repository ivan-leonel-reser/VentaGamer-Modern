import type { ReactNode } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthStore } from "../features/auth/auth.store";
import { EmptyState } from "./ui/EmptyState";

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
 * Guard declarativo de rutas (bug M3 / mejora 5.3).
 *
 * ```tsx
 * <Route path="audit" element={
 *   <RequirePermission anyOf={["audit.read"]}><AuditPage /></RequirePermission>
 * } />
 * ```
 *
 * Sin sesion redirige a `/login?return=<ruta actual>`; con sesion pero sin
 * permiso muestra el EmptyState de acceso restringido. Al vivir FUERA de la
 * pagina, el early-return ya no cambia la cantidad de hooks del componente
 * hijo (que era la causa del "Rendered fewer hooks than expected").
 */
export function RequirePermission({
  anyOf,
  allOf,
  requireAuth = true,
  fallback,
  children,
}: Props) {
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const hasAnyPermission = useAuthStore((s) => s.hasAnyPermission);
  const hasAllPermissions = useAuthStore((s) => s.hasAllPermissions);

  const needsAuth = requireAuth || !!anyOf?.length || !!allOf?.length;

  if (needsAuth && !user) {
    const returnTo = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?return=${encodeURIComponent(returnTo)}`} replace />;
  }

  const granted =
    (!anyOf?.length || hasAnyPermission(anyOf)) &&
    (!allOf?.length || hasAllPermissions(allOf));

  if (!granted) {
    if (fallback !== undefined) return <>{fallback}</>;
    const missing = [...(allOf ?? []), ...(anyOf ?? [])];
    return (
      <EmptyState
        icon="⊘"
        title="Acceso restringido"
        description={
          <>
            Tu rol no tiene permisos para esta sección.
            {missing.length > 0 && (
              <>
                <br />
                <span className="font-mono text-[0.7rem] text-fg-muted">
                  requiere :: {missing.join(allOf?.length ? " + " : " | ")}
                </span>
              </>
            )}
          </>
        }
        action={
          <Link to="/" className="btn btn-primary">
            ▶ Volver al catálogo
          </Link>
        }
      />
    );
  }

  return <>{children ?? <Outlet />}</>;
}
