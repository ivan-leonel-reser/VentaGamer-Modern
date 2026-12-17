/**
 * Destino despues del login (`/login?return=<ruta>`).
 *
 * Solo aceptamos rutas internas: `?return=https://evil.com`, `//evil.com` o
 * `/\evil.com` (que algunos navegadores normalizan a `//`) vuelven a `/`.
 * Volver a /login despues de loguearse dejaria al usuario en un loop.
 */
export function safeReturnTo(raw: string | null | undefined): string {
  if (!raw) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  if (raw === "/login" || raw.startsWith("/login?") || raw.startsWith("/login#")) return "/";
  return raw;
}
