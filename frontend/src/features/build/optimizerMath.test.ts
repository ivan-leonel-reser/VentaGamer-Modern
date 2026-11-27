import { AxiosError } from "axios";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { describe, expect, it } from "vitest";
import type { BuildItem } from "../compatibility/compatibility.types";
import {
  changedVersus,
  formatDecimal,
  isEndpointMissing,
  itemsToBuy,
  performativeKey,
  performativeTone,
  pruneRatio,
  speedup,
} from "./optimizerMath";

function httpError(status: number, data: unknown = ""): AxiosError {
  const config = { headers: {} } as InternalAxiosRequestConfig;
  const response = { status, statusText: "", data, headers: {}, config } as AxiosResponse;
  return new AxiosError(`HTTP ${status}`, "ERR_BAD_REQUEST", config, undefined, response);
}

function item(productId: number, alreadyOwned = false): BuildItem {
  return {
    componentType: "Cpu",
    productId,
    title: `P${productId}`,
    brand: null,
    model: null,
    price: 100,
    stock: 1,
    imageUrl: null,
    alreadyOwned,
    reason: "",
  };
}

describe("optimizador exacto (U7): metricas", () => {
  it("speedup = secuencial / paralelo, y null si algun tiempo no sirve", () => {
    expect(speedup({ sequentialMs: 40, elapsedMs: 10 })).toBe(4);
    // Espacio chico: repartir cuesta mas de lo que ahorra (Amdahl), speedup < 1.
    expect(speedup({ sequentialMs: 0.15, elapsedMs: 11.12 })).toBeLessThan(1);
    expect(speedup({ sequentialMs: 10, elapsedMs: 0 })).toBeNull();
    expect(speedup({ sequentialMs: Number.NaN, elapsedMs: 3 })).toBeNull();
  });

  it("fraccion podada sobre todo lo tocado", () => {
    expect(pruneRatio({ nodesExplored: 25, pruned: 75 })).toBe(0.75);
    expect(pruneRatio({ nodesExplored: 0, pruned: 0 })).toBe(0);
  });

  it("formatea decimales segun el idioma activo (es)", () => {
    expect(formatDecimal(11.123)).toBe("11,12");
    expect(formatDecimal(null)).toBe("—");
  });

  it("detecta que piezas cambia una opcion respecto de la mejor", () => {
    const best = { items: [item(1), item(2), item(3)] };
    const other = { items: [item(1), item(4), item(5)] };
    expect([...changedVersus(best, other)].sort()).toEqual([4, 5]);
    expect(changedVersus(best, best).size).toBe(0);
  });

  it("no agrega al carrito lo que el usuario ya tiene", () => {
    expect(itemsToBuy({ items: [item(1, true), item(2)] }).map((i) => i.productId)).toEqual([2]);
  });
});

describe("negociacion FIPA (U6): performativas", () => {
  it("cada performativa tiene su color y las desconocidas quedan neutras", () => {
    expect(performativeTone("cfp")).toBe("cyan");
    expect(performativeTone("propose")).toBe("magenta");
    expect(performativeTone("accept-proposal")).toBe("green");
    expect(performativeTone("reject-proposal")).toBe("yellow");
    expect(performativeTone("failure")).toBe("red");
    expect(performativeTone("INFORM-DONE")).toBe("green");
    expect(performativeTone("query-ref")).toBe("muted");
  });

  it("mapea a la clave i18n en camelCase", () => {
    expect(performativeKey("accept-proposal")).toBe("acceptProposal");
    expect(performativeKey("inform-done")).toBe("informDone");
    expect(performativeKey("cfp")).toBe("cfp");
    expect(performativeKey("query-ref")).toBeNull();
  });

  it("un 404 significa endpoint no desplegado; otros errores no", () => {
    expect(isEndpointMissing(httpError(404))).toBe(true);
    expect(isEndpointMissing(httpError(503, { error: "optimizador_ocupado" }))).toBe(false);
    expect(isEndpointMissing(new Error("boom"))).toBe(false);
  });
});
