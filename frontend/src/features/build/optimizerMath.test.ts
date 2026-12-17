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
  amdahl,
  describeAclContent,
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
  it("Amdahl: fraccion serial = parte no repartida / total, y techo de speedup con n workers", () => {
    const r = amdahl({ sequentialMs: 0.15, elapsedMs: 11.12, workers: 14 })!;
    expect(r.serialFraction).toBeCloseTo(0.0135, 3);
    expect(r.maxSpeedup).toBeCloseTo(11.9, 1);
    // Sin parte serial el techo es n; todo serial, 1.
    expect(amdahl({ sequentialMs: 0, elapsedMs: 10, workers: 8 })!.maxSpeedup).toBe(8);
    expect(amdahl({ sequentialMs: 10, elapsedMs: 10, workers: 8 })!.maxSpeedup).toBe(1);
    expect(amdahl({ sequentialMs: 1, elapsedMs: 0, workers: 4 })).toBeNull();
    expect(amdahl({ sequentialMs: Number.NaN, elapsedMs: 3, workers: 4 })).toBeNull();
  });

  it("describe el contenido ACL real del backend (objetos de la ontologia) y tambien texto", () => {
    // Forma real de /api/compatibility/negotiate: content es un objeto, no un string.
    expect(describeAclContent("cfp", { componentType: "Gpu", bandMax: 441.6, affordable: 847.06 })).toEqual({
      key: "cfp",
      params: { type: "Gpu", bandMax: 441.6, affordable: 847.06 },
    });
    expect(describeAclContent("propose", { title: "Intel Arc A750 8GB", brand: "Intel", price: 199.99, reason: "en franja" }).key).toBe("propose");
    expect(describeAclContent("accept-proposal", { productId: 59, price: 419.99 }).params).toEqual({ id: 59, price: 419.99 });
    expect(describeAclContent("refuse", { reason: "No tengo Placa madre compatible" })).toEqual({
      key: "text",
      params: { text: "No tengo Placa madre compatible" },
    });
    expect(describeAclContent("inform-done", { title: "RX 7700 XT", result: "Reservado" }).key).toBe("done");
    expect(describeAclContent("cfp", "Busco CPU")).toEqual({ key: "text", params: { text: "Busco CPU" } });
    expect(describeAclContent("failure", null).key).toBe("empty");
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
