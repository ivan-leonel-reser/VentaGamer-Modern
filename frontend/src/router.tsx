import type { ComponentType } from "react";
import { createBrowserRouter } from "react-router-dom";
import type { RouteObject } from "react-router-dom";
import { Layout } from "./components/Layout";
import { RequirePermission } from "./components/RequirePermission";
import { RootShell } from "./components/RootShell";
import { RouteErrorPage } from "./components/RouteErrorPage";
import { Spinner } from "./components/ui/Spinner";
import type { RouteHandle } from "./lib/documentTitle";

// Bundle inicial: lo que ve un visitante anonimo al entrar.
import { CatalogPage } from "./routes/CatalogPage";
import { LoginPage } from "./routes/LoginPage";
import { NotFoundPage } from "./routes/NotFoundPage";
import { ProductDetailPage } from "./routes/ProductDetailPage";

type Guard = { anyOf?: string[]; allOf?: string[] };

/**
 * Code splitting por ruta (`lazy` del data router): carrito, pedidos, armador
 * y todo lo administrativo salen del bundle inicial. El router baja el chunk
 * ANTES de navegar (la pantalla anterior queda visible con la barra de
 * progreso de RootShell) y, si el chunk ya no existe porque hubo un deploy,
 * el error cae en el `errorElement`, que recarga una vez (lib/chunkReload.ts).
 */
function lazyPage(load: () => Promise<ComponentType>, guard?: Guard | true) {
  return async () => {
    const Page = await load();
    if (!guard) return { element: <Page /> };
    return {
      element: (
        <RequirePermission {...(guard === true ? {} : guard)}>
          <Page />
        </RequirePermission>
      ),
    };
  };
}

const title = (titleKey: string): RouteHandle => ({ titleKey });

/** Rutas de la app (exportadas para los tests con `createMemoryRouter`). */
export const routes: RouteObject[] = [
  {
    element: <RootShell />,
    errorElement: <RouteErrorPage fullPage />,
    hydrateFallbackElement: (
      <div className="min-h-dvh grid place-items-center">
        <Spinner />
      </div>
    ),
    children: [
      {
        element: <Layout />,
        children: [
          {
            // Ruta sin path: el error de una pantalla se muestra DENTRO del Layout.
            errorElement: <RouteErrorPage />,
            children: [
              { index: true, element: <CatalogPage />, handle: title("titles.catalog") },
              { path: "product/:id", element: <ProductDetailPage />, handle: title("titles.product") },
              { path: "login", element: <LoginPage />, handle: title("titles.login") },
              {
                path: "build",
                lazy: lazyPage(() => import("./routes/BuildPage").then((m) => m.BuildPage)),
                handle: title("titles.build"),
              },
              {
                path: "home",
                lazy: lazyPage(() => import("./routes/HomePage").then((m) => m.HomePage)),
                handle: title("titles.home"),
              },
              {
                path: "register",
                lazy: lazyPage(() => import("./routes/RegisterPage").then((m) => m.RegisterPage)),
                handle: title("titles.register"),
              },
              {
                path: "password-reset",
                lazy: lazyPage(() =>
                  import("./routes/PasswordResetPage").then((m) => m.PasswordResetPage)
                ),
                handle: title("titles.passwordReset"),
              },
              {
                path: "cart",
                lazy: lazyPage(() => import("./routes/CartPage").then((m) => m.CartPage), {
                  anyOf: ["cart.use"],
                }),
                handle: title("titles.cart"),
              },
              {
                path: "wishlist",
                lazy: lazyPage(() => import("./routes/WishlistPage").then((m) => m.WishlistPage), {
                  anyOf: ["wishlist.use"],
                }),
                handle: title("titles.wishlist"),
              },
              {
                path: "builds",
                lazy: lazyPage(() => import("./routes/SavedBuildsPage").then((m) => m.SavedBuildsPage), {
                  anyOf: ["wishlist.use"],
                }),
                handle: title("titles.builds"),
              },
              {
                path: "builds/:id",
                lazy: lazyPage(
                  () => import("./routes/SavedBuildDetailPage").then((m) => m.SavedBuildDetailPage),
                  { anyOf: ["wishlist.use"] }
                ),
                handle: title("titles.buildDetail"),
              },
              {
                path: "orders",
                lazy: lazyPage(() => import("./routes/MyOrdersPage").then((m) => m.MyOrdersPage), true),
                handle: title("titles.orders"),
              },
              {
                path: "orders/:id",
                lazy: lazyPage(
                  () => import("./routes/OrderDetailPage").then((m) => m.OrderDetailPage),
                  true
                ),
                handle: title("titles.order"),
              },
              {
                path: "admin",
                lazy: lazyPage(() => import("./routes/AdminPage").then((m) => m.AdminPage), {
                  anyOf: ["roles.read", "users.register"],
                }),
                handle: title("titles.admin"),
              },
              {
                path: "admin/products",
                lazy: lazyPage(
                  () => import("./routes/AdminProductsPage").then((m) => m.AdminProductsPage),
                  { anyOf: ["products.write"] }
                ),
                handle: title("titles.adminProducts"),
              },
              {
                path: "admin/orders",
                lazy: lazyPage(
                  () => import("./routes/AdminOrdersPage").then((m) => m.AdminOrdersPage),
                  { anyOf: ["orders.read.all"] }
                ),
                handle: title("titles.adminOrders"),
              },
              {
                path: "admin/ai",
                lazy: lazyPage(() => import("./routes/AiConfigPage").then((m) => m.AiConfigPage), {
                  anyOf: ["roles.write"],
                }),
                handle: title("titles.adminAi"),
              },
              {
                path: "audit",
                lazy: lazyPage(() => import("./routes/AuditPage").then((m) => m.AuditPage), {
                  anyOf: ["audit.read"],
                }),
                handle: title("titles.audit"),
              },
              {
                path: "maintenance",
                lazy: lazyPage(
                  () => import("./routes/MaintenancePage").then((m) => m.MaintenancePage),
                  { anyOf: ["backup.manage", "integrity.check"] }
                ),
                handle: title("titles.maintenance"),
              },
              {
                path: "config",
                lazy: lazyPage(
                  () => import("./routes/ConfigurationPage").then((m) => m.ConfigurationPage),
                  { anyOf: ["profile.read", "config.read"] }
                ),
                handle: title("titles.config"),
              },
              {
                path: "help",
                lazy: lazyPage(() => import("./routes/HelpPage").then((m) => m.HelpPage)),
                handle: title("titles.help"),
              },
              { path: "*", element: <NotFoundPage />, handle: title("titles.notFound") },
            ],
          },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
