import { api } from "../../lib/api";
import type { AuthResponse, LoginRequest, RegisterRequest, UserInfo } from "./auth.types";

export { toSession } from "./toSession";

// Los endpoints de auth nunca disparan el refresh automatico: un 401 del
// login es "credenciales invalidas", no "token vencido".

export async function login(req: LoginRequest): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>("/auth/login", req, { skipAuthRefresh: true });
  return data;
}

export async function register(req: RegisterRequest): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>("/auth/register", req, { skipAuthRefresh: true });
  return data;
}

export async function me(): Promise<UserInfo> {
  const { data } = await api.get<UserInfo>("/auth/me");
  return data;
}

/** Revoca el refresh token y borra la cookie (best-effort). */
export async function logoutRemote(): Promise<void> {
  await api.post("/auth/logout", null, { skipAuthRefresh: true });
}
