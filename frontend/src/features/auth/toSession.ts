import type { AuthResponse, Session } from "./auth.types";

/**
 * Adapta la respuesta del backend (`login`, `register`, `refresh`) al payload
 * del store. Vive en su propio modulo para que `lib/api.ts` lo use sin
 * importar `auth.api.ts` (que a su vez importa `lib/api.ts`).
 */
export function toSession(res: AuthResponse): Session {
  return {
    token: res.accessToken,
    expiresAtUtc: res.expiresAtUtc,
    user: res.user,
  };
}
