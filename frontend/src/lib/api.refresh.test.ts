import { AxiosError, AxiosHeaders } from "axios";
import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "../features/auth/auth.store";
import { api, onSessionEnded, refreshClient, refreshSession } from "./api";

const user = { id: 7, username: "cliente", roleName: "User", languageCode: "es", permissions: ["cart.use"] };

function inMinutes(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function respond(config: InternalAxiosRequestConfig, status: number, data: unknown): Promise<AxiosResponse> {
  const response = { status, statusText: "", data, headers: {}, config } as AxiosResponse;
  if (status >= 400)
    return Promise.reject(new AxiosError("fail", "ERR_BAD_REQUEST", config, undefined, response));
  return Promise.resolve(response);
}

const originalRefreshAdapter = refreshClient.defaults.adapter;
const originalApiAdapter = api.defaults.adapter;

beforeEach(() => {
  useAuthStore.setState({ token: "viejo", expiresAtUtc: inMinutes(20), user, status: "ready" });
});

afterEach(() => {
  refreshClient.defaults.adapter = originalRefreshAdapter;
  api.defaults.adapter = originalApiAdapter;
  useAuthStore.setState({ token: null, expiresAtUtc: null, user: null, status: "ready" });
});

describe("refreshSession", () => {
  it("deduplica: N llamadas concurrentes hacen UN solo POST /auth/refresh", async () => {
    const calls: string[] = [];
    refreshClient.defaults.adapter = (async (config) => {
      calls.push(`${config.method} ${config.url}`);
      await new Promise((r) => setTimeout(r, 10));
      return respond(config, 200, { accessToken: "nuevo", expiresAtUtc: inMinutes(30), user });
    }) as AxiosAdapter;

    const results = await Promise.all([refreshSession(), refreshSession(), refreshSession()]);

    expect(calls).toEqual(["post /auth/refresh"]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(useAuthStore.getState().token).toBe("nuevo");
  });

  it("un 401 del refresh es un rechazo; sin respuesta es un problema de red", async () => {
    refreshClient.defaults.adapter = ((config) =>
      respond(config, 401, { status: 401, error: "refresh_invalido" })) as AxiosAdapter;
    await expect(refreshSession()).resolves.toEqual({ ok: false, reason: "rejected" });

    refreshClient.defaults.adapter = ((config) =>
      Promise.reject(new AxiosError("Network Error", "ERR_NETWORK", config))) as AxiosAdapter;
    await expect(refreshSession()).resolves.toEqual({ ok: false, reason: "network" });
  });

  it("un 429 o un 5xx del refresh no cierran la sesion (son transitorios)", async () => {
    // Recargar varias veces seguidas topaba el limitador y el front lo tomaba como rechazo.
    refreshClient.defaults.adapter = ((config) =>
      respond(config, 429, { status: 429, error: "demasiadas_solicitudes" })) as AxiosAdapter;
    await expect(refreshSession()).resolves.toEqual({ ok: false, reason: "network" });

    refreshClient.defaults.adapter = ((config) => respond(config, 503, { status: 503 })) as AxiosAdapter;
    await expect(refreshSession()).resolves.toEqual({ ok: false, reason: "network" });
  });
});

describe("interceptor de 401", () => {
  it("ante un 401 hace un refresh y reintenta UNA vez con el token nuevo", async () => {
    refreshClient.defaults.adapter = ((config) =>
      respond(config, 200, { accessToken: "nuevo", expiresAtUtc: inMinutes(30), user })) as AxiosAdapter;
    const seen: string[] = [];
    api.defaults.adapter = ((config) => {
      const auth = String(AxiosHeaders.from(config.headers).get("Authorization"));
      seen.push(auth);
      return auth === "Bearer nuevo" ? respond(config, 200, { ok: true }) : respond(config, 401, { status: 401 });
    }) as AxiosAdapter;

    const res = await api.get("/cart");
    expect(res.data).toEqual({ ok: true });
    expect(seen).toEqual(["Bearer viejo", "Bearer nuevo"]);
  });

  it("si el refresh falla termina la sesion y avisa", async () => {
    refreshClient.defaults.adapter = ((config) => respond(config, 401, { error: "refresh_invalido" })) as AxiosAdapter;
    api.defaults.adapter = ((config) => respond(config, 401, { status: 401 })) as AxiosAdapter;
    const listener = vi.fn();
    const unsubscribe = onSessionEnded(listener);

    await expect(api.get("/cart")).rejects.toBeInstanceOf(AxiosError);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().token).toBeNull();
    unsubscribe();
  });
});
