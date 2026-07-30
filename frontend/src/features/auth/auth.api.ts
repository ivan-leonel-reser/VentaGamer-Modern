import { api } from "../../lib/api";
import type {
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  Session,
  UserInfo,
} from "./auth.types";

export async function login(req: LoginRequest): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>("/auth/login", req);
  return data;
}

export async function register(req: RegisterRequest): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>("/auth/register", req);
  return data;
}

export async function me(): Promise<UserInfo> {
  const { data } = await api.get<UserInfo>("/auth/me");
  return data;
}

/**
 * Adapta la respuesta del backend al payload del store:
 * `setSession(toSession(res))` en vez de repetir el mapeo en cada pagina.
 */
export function toSession(res: AuthResponse): Session {
  return {
    token: res.accessToken,
    expiresAtUtc: res.expiresAtUtc,
    user: res.user,
  };
}
