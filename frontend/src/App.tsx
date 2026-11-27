import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router-dom";
import { ErrorBoundary } from "./components/ErrorBoundary";
// Import con efecto: aplica tema / scanlines / reduce-motion en <html> apenas
// arranca la app, antes del primer render.
import "./features/preferences/preferences.store";
import { queryClient } from "./lib/queryClient";
import { router } from "./router";

/**
 * Raiz de la app. El router es un data router (`createBrowserRouter`) para
 * poder usar `errorElement` por ruta y `handle` (titulo de cada pantalla).
 * Los providers que necesitan el router (toasts, confirmaciones, sesion)
 * viven en `RootShell`.
 */
function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;
