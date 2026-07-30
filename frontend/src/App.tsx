import { QueryClientProvider } from "@tanstack/react-query";
import { lazy, useCallback, useEffect, useRef } from "react";
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Layout } from "./components/Layout";
import { RequirePermission } from "./components/RequirePermission";
import { ConfirmProvider } from "./components/ui/ConfirmDialog";
import { ToastProvider, useToast } from "./components/ui/ToastProvider";
import { isSessionExpired, useAuthStore } from "./features/auth/auth.store";
// Import con efecto: aplica tema / scanlines / reduce-motion en <html> apenas
// arranca la app, antes del primer render (mejora 1.10).
import "./features/preferences/preferences.store";
import { onSessionEnded } from "./lib/api";
import type { SessionEndedReason } from "./lib/api";
import { queryClient } from "./lib/queryClient";

// Rutas publicas / criticas: van en el bundle inicial.
import { CartPage } from "./routes/CartPage";
import { CatalogPage } from "./routes/CatalogPage";
import { LoginPage } from "./routes/LoginPage";
import { MyOrdersPage } from "./routes/MyOrdersPage";
import { NotFoundPage } from "./routes/NotFoundPage";
import { OrderDetailPage } from "./routes/OrderDetailPage";
import { ProductDetailPage } from "./routes/ProductDetailPage";

// Code splitting (mejora 4.1): admin/audit/mantenimiento/IA y las paginas
// secundarias salen del bundle que descarga un visitante anonimo.
const AdminPage = lazy(() =>
  import("./routes/AdminPage").then((m) => ({ default: m.AdminPage }))
);
const AdminProductsPage = lazy(() =>
  import("./routes/AdminProductsPage").then((m) => ({ default: m.AdminProductsPage }))
);
const AdminOrdersPage = lazy(() =>
  import("./routes/AdminOrdersPage").then((m) => ({ default: m.AdminOrdersPage }))
);
const AiConfigPage = lazy(() =>
  import("./routes/AiConfigPage").then((m) => ({ default: m.AiConfigPage }))
);
const AuditPage = lazy(() =>
  import("./routes/AuditPage").then((m) => ({ default: m.AuditPage }))
);
const MaintenancePage = lazy(() =>
  import("./routes/MaintenancePage").then((m) => ({ default: m.MaintenancePage }))
);
const ConfigurationPage = lazy(() =>
  import("./routes/ConfigurationPage").then((m) => ({ default: m.ConfigurationPage }))
);
const HelpPage = lazy(() =>
  import("./routes/HelpPage").then((m) => ({ default: m.HelpPage }))
);
const HomePage = lazy(() =>
  import("./routes/HomePage").then((m) => ({ default: m.HomePage }))
);
// Armador guiado: publico, pero pesa lo suyo y no lo abre todo el mundo.
const BuildPage = lazy(() =>
  import("./routes/BuildPage").then((m) => ({ default: m.BuildPage }))
);
const RegisterPage = lazy(() =>
  import("./routes/RegisterPage").then((m) => ({ default: m.RegisterPage }))
);
const PasswordResetPage = lazy(() =>
  import("./routes/PasswordResetPage").then((m) => ({ default: m.PasswordResetPage }))
);

/** Cada 30s revisa si el JWT vencio; ademas escucha los 401 del interceptor. */
const EXPIRY_POLL_MS = 30_000;

function SessionWatcher() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  // Ref para no re-suscribir el listener en cada navegacion.
  const locationRef = useRef(location);
  useEffect(() => {
    locationRef.current = location;
  }, [location]);

  const handleSessionEnded = useCallback(
    (reason: SessionEndedReason) => {
      const { pathname, search } = locationRef.current;
      toast.error(
        reason === "expired"
          ? "Sesión expirada · volvé a iniciar sesión"
          : "Sesión cerrada · tu acceso ya no es válido",
        { title: "AUTH" }
      );
      if (pathname === "/login") return;
      const returnTo = `${pathname}${search}`;
      navigate(`/login?return=${encodeURIComponent(returnTo)}`, { replace: true });
    },
    [navigate, toast]
  );

  useEffect(() => onSessionEnded(handleSessionEnded), [handleSessionEnded]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!isSessionExpired()) return;
      useAuthStore.getState().logout();
      handleSessionEnded("expired");
    }, EXPIRY_POLL_MS);
    return () => window.clearInterval(timer);
  }, [handleSessionEnded]);

  return null;
}

function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <ToastProvider>
            <ConfirmProvider>
              <SessionWatcher />
              <Routes>
                <Route element={<Layout />}>
                  <Route index element={<CatalogPage />} />
                  {/* Detalle de producto: público, igual que el catálogo. */}
                  <Route path="product/:id" element={<ProductDetailPage />} />
                  {/* Armador de PC: los endpoints de compatibilidad son públicos. */}
                  <Route path="build" element={<BuildPage />} />
                  <Route path="home" element={<HomePage />} />
                  <Route path="login" element={<LoginPage />} />
                  <Route path="register" element={<RegisterPage />} />
                  <Route path="password-reset" element={<PasswordResetPage />} />

                  <Route
                    path="cart"
                    element={
                      <RequirePermission anyOf={["cart.use"]}>
                        <CartPage />
                      </RequirePermission>
                    }
                  />
                  <Route
                    path="orders"
                    element={
                      <RequirePermission>
                        <MyOrdersPage />
                      </RequirePermission>
                    }
                  />
                  <Route
                    path="orders/:id"
                    element={
                      <RequirePermission>
                        <OrderDetailPage />
                      </RequirePermission>
                    }
                  />

                  <Route
                    path="admin"
                    element={
                      <RequirePermission anyOf={["roles.read", "users.register"]}>
                        <AdminPage />
                      </RequirePermission>
                    }
                  />
                  <Route
                    path="admin/products"
                    element={
                      <RequirePermission anyOf={["products.write"]}>
                        <AdminProductsPage />
                      </RequirePermission>
                    }
                  />
                  <Route
                    path="admin/orders"
                    element={
                      <RequirePermission anyOf={["orders.read.all"]}>
                        <AdminOrdersPage />
                      </RequirePermission>
                    }
                  />
                  <Route
                    path="admin/ai"
                    element={
                      <RequirePermission anyOf={["roles.write"]}>
                        <AiConfigPage />
                      </RequirePermission>
                    }
                  />
                  <Route
                    path="audit"
                    element={
                      <RequirePermission anyOf={["audit.read"]}>
                        <AuditPage />
                      </RequirePermission>
                    }
                  />
                  <Route
                    path="maintenance"
                    element={
                      <RequirePermission anyOf={["backup.manage", "integrity.check"]}>
                        <MaintenancePage />
                      </RequirePermission>
                    }
                  />
                  <Route
                    path="config"
                    element={
                      <RequirePermission anyOf={["profile.read", "config.read"]}>
                        <ConfigurationPage />
                      </RequirePermission>
                    }
                  />

                  <Route path="help" element={<HelpPage />} />
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Routes>
            </ConfirmProvider>
          </ToastProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
