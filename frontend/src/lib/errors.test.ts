import { AxiosError, AxiosHeaders } from "axios";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { describe, expect, it } from "vitest";
import { extensionList, fieldError, toApiError } from "./errors";

function axiosError(status: number, data: unknown): AxiosError {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  const response = { status, data, statusText: "", headers: {}, config } as AxiosResponse;
  return new AxiosError("Request failed", "ERR_BAD_RESPONSE", config, undefined, response);
}

describe("toApiError", () => {
  it("lee ProblemDetails (RFC 9457) con codigo, errores por campo y extensiones", () => {
    const err = toApiError(
      axiosError(400, {
        type: "https://ventagamer.dev/errors/validacion",
        title: "Validation failed",
        status: 400,
        detail: "One or more validation errors occurred.",
        instance: "/api/auth/register",
        error: "username_existe",
        traceId: "00-abc-01",
        errors: { username: ["El usuario ya existe"], Password: ["Muy corta"] },
      })
    );
    expect(err.status).toBe(400);
    expect(err.code).toBe("username_existe");
    expect(err.traceId).toBe("00-abc-01");
    // Codigo conocido ⇒ texto traducido en lugar del `detail` en ingles.
    expect(err.message).toBe("Ese nombre de usuario ya está en uso.");
    expect(fieldError(err, "username")).toBe("El usuario ya existe");
    // Los nombres de campo se comparan sin importar mayusculas.
    expect(fieldError(err, "password")).toBe("Muy corta");
  });

  it("con codigos genericos de validacion prefiere el `detail` del server", () => {
    const err = toApiError(axiosError(400, { status: 400, error: "validacion", detail: "El precio no puede ser negativo" }));
    expect(err.message).toBe("El precio no puede ser negativo");
  });

  it("usa `detail` cuando el codigo no es conocido", () => {
    const err = toApiError(axiosError(409, { title: "Conflict", status: 409, detail: "Algo raro paso", error: "otro_codigo" }));
    expect(err.code).toBe("otro_codigo");
    expect(err.message).toBe("Algo raro paso");
  });

  it("tolera el formato viejo { error, message }", () => {
    const err = toApiError(axiosError(409, { error: "stock_insuficiente", message: "No hay stock" }));
    expect(err.code).toBe("stock_insuficiente");
    expect(err.message).toMatch(/stock suficiente/);
  });

  it("expone extensiones de lista (productos del checkout)", () => {
    const err = toApiError(
      axiosError(409, { status: 409, error: "productos_no_disponibles", products: ["Ryzen 5 5600", "RTX 4070"] })
    );
    expect(extensionList(err, "products")).toEqual(["Ryzen 5 5600", "RTX 4070"]);
  });

  it("sin respuesta del server es un error de red (status 0)", () => {
    const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
    const err = toApiError(new AxiosError("Network Error", "ERR_NETWORK", config));
    expect(err.status).toBe(0);
    expect(err.message).toMatch(/conectarnos|conexión/);
  });

  it("errores que no son de axios no rompen", () => {
    expect(toApiError(new Error("boom")).message).toBeTruthy();
    expect(toApiError("x").status).toBe(0);
  });
});
