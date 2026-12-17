import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { queryKeys } from "../../lib/queryKeys";
import type { AiAction } from "./ai.types";
import {
  applyAiActionProposed,
  formatCountdown,
  isTerminalActionError,
  removeAction,
  secondsLeft,
  upsertAction,
} from "./aiActions";

function action(id: string, overrides: Partial<AiAction> = {}): AiAction {
  return {
    id,
    kind: "cart.add",
    summary: `Agregar 1 × Producto ${id} al carrito`,
    status: "Pending",
    createdAtUtc: "2026-11-27T19:00:00Z",
    expiresAtUtc: "2026-11-27T19:10:00Z",
    productId: 20,
    quantity: 1,
    failureCode: null,
    ...overrides,
  };
}

describe("formatCountdown", () => {
  it("formatea m:ss y h:mm:ss", () => {
    expect(formatCountdown(272)).toBe("4:32");
    expect(formatCountdown(59)).toBe("0:59");
    expect(formatCountdown(600)).toBe("10:00");
    expect(formatCountdown(3725)).toBe("1:02:05");
  });

  it("nunca muestra negativos ni decimales", () => {
    expect(formatCountdown(-5)).toBe("0:00");
    expect(formatCountdown(9.9)).toBe("0:09");
  });
});

describe("secondsLeft", () => {
  const expires = "2026-11-27T19:10:00Z";
  const at = (iso: string) => Date.parse(iso);

  it("redondea para arriba los segundos que faltan", () => {
    expect(secondsLeft(expires, at("2026-11-27T19:05:27.500Z"))).toBe(273);
    expect(secondsLeft(expires, at("2026-11-27T19:09:59.900Z"))).toBe(1);
  });

  it("vencida o fecha invalida ⇒ 0", () => {
    expect(secondsLeft(expires, at("2026-11-27T19:10:00Z"))).toBe(0);
    expect(secondsLeft(expires, at("2026-11-27T20:00:00Z"))).toBe(0);
    expect(secondsLeft("no-es-fecha", Date.now())).toBe(0);
  });

  it("tolera fechas sin offset (las toma como UTC)", () => {
    expect(secondsLeft("2026-11-27T19:10:00", at("2026-11-27T19:09:00Z"))).toBe(60);
  });
});

describe("upsertAction / removeAction", () => {
  it("inserta nuevas ordenadas por creacion (la mas vieja primero)", () => {
    const older = action("a", { createdAtUtc: "2026-11-27T18:00:00Z" });
    const newer = action("b", { createdAtUtc: "2026-11-27T19:00:00Z" });
    expect(upsertAction([newer], older).map((a) => a.id)).toEqual(["a", "b"]);
    expect(upsertAction(undefined, newer).map((a) => a.id)).toEqual(["b"]);
  });

  it("reemplaza por id (no duplica si el evento llega dos veces)", () => {
    const first = action("a");
    const again = action("a", { summary: "otro resumen" });
    const list = upsertAction(upsertAction([], first), again);
    expect(list).toHaveLength(1);
    expect(list[0].summary).toBe("otro resumen");
  });

  it("si la version nueva ya no esta pendiente, la saca", () => {
    const list = upsertAction([action("a"), action("b")], action("a", { status: "Confirmed" }));
    expect(list.map((a) => a.id)).toEqual(["b"]);
  });

  it("removeAction saca por id", () => {
    expect(removeAction([action("a"), action("b")], "a").map((a) => a.id)).toEqual(["b"]);
    expect(removeAction(undefined, "a")).toEqual([]);
  });
});

describe("applyAiActionProposed (evento del hub)", () => {
  it("hace upsert en la cache de pendientes sin requests", () => {
    const qc = new QueryClient();
    qc.setQueryData(queryKeys.ai.actions(), [action("a")]);
    applyAiActionProposed(qc, action("b", { createdAtUtc: "2026-11-27T19:01:00Z" }));
    applyAiActionProposed(qc, action("b", { createdAtUtc: "2026-11-27T19:01:00Z" }));
    expect(qc.getQueryData<AiAction[]>(queryKeys.ai.actions())?.map((a) => a.id)).toEqual(["a", "b"]);
  });

  it("crea la cache si todavia no se habia pedido el listado", () => {
    const qc = new QueryClient();
    applyAiActionProposed(qc, action("x"));
    expect(qc.getQueryData<AiAction[]>(queryKeys.ai.actions())).toHaveLength(1);
  });

  it("ignora payloads sin id", () => {
    const qc = new QueryClient();
    applyAiActionProposed(qc, {} as AiAction);
    expect(qc.getQueryData(queryKeys.ai.actions())).toBeUndefined();
  });
});

describe("isTerminalActionError", () => {
  it("4xx de negocio sacan la tarjeta; 5xx, red, 401 y 429 no", () => {
    expect(isTerminalActionError(409)).toBe(true);
    expect(isTerminalActionError(404)).toBe(true);
    expect(isTerminalActionError(500)).toBe(false);
    expect(isTerminalActionError(0)).toBe(false);
    expect(isTerminalActionError(401)).toBe(false);
    expect(isTerminalActionError(429)).toBe(false);
  });
});
