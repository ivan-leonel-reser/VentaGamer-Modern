/**
 * Recarga automatica ante "chunk load error".
 *
 * Despues de un deploy, una pestana abierta con el `index.html` viejo pide
 * chunks con hashes que ya no existen y `import()` falla. La solucion es
 * recargar para traer el `index.html` nuevo — pero UNA sola vez: si el chunk
 * falla de nuevo (offline, CDN caida) mostramos la pantalla de error en vez
 * de entrar en un loop de recargas.
 */

const STORAGE_KEY = "ventagamer.chunk-reload-at";
/** Ventana en la que no volvemos a recargar solos. */
const WINDOW_MS = 30_000;

const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk [\w-]+ failed|Unable to preload CSS/i;

export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return CHUNK_ERROR.test(text);
}

/** Recarga si no lo hicimos en los ultimos 30 s. Devuelve `true` si recargo. */
export function reloadOnceForChunkError(): boolean {
  try {
    const last = Number(sessionStorage.getItem(STORAGE_KEY) ?? 0);
    if (Date.now() - last < WINDOW_MS) return false;
    sessionStorage.setItem(STORAGE_KEY, String(Date.now()));
  } catch {
    return false; // sin sessionStorage no podemos garantizar "una sola vez"
  }
  window.location.reload();
  return true;
}
