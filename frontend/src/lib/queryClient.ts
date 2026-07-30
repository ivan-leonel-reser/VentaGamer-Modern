import { QueryClient } from "@tanstack/react-query";

/**
 * QueryClient unico de la app.
 *
 * Vive en su propio modulo (y no en App.tsx) para poder importarlo desde
 * cualquier lado sin arrastrar el arbol de React: el store de auth lo usa
 * para limpiar la cache en login/logout (bug M5 — el carrito de un usuario
 * se le mostraba al siguiente).
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

/** Borra TODA la cache de queries/mutations. Usar al cambiar de identidad. */
export function resetQueryCache() {
  queryClient.clear();
}
