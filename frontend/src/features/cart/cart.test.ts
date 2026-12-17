import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { queryKeys } from "../../lib/queryKeys";
import { expandByQuantity } from "../compatibility/expandByQuantity";
import { applyStockChanges } from "../live/liveCache";
import { availableTransitions } from "../orders/orderStatus";
import { safeReturnTo } from "../../lib/safeReturnTo";
import type { Cart, CartItem } from "./cart.types";
import { cartSignature, clearCheckoutAttempt, idempotencyKeyFor, isRetryableCheckoutError } from "./checkoutAttempt";

function item(productId: number, quantity: number, unitPrice = 100): CartItem {
  return {
    cartItemId: productId * 10,
    productId,
    productTitle: `P${productId}`,
    category: "Cpu",
    imageUrl: null,
    unitPrice,
    quantity,
    lineTotal: unitPrice * quantity,
    isAvailable: true,
  };
}

const cart = (items: CartItem[]): Cart => ({ id: 1, items, total: items.reduce((s, i) => s + i.lineTotal, 0) });

describe("Idempotency-Key del checkout (B6)", () => {
  it("el mismo carrito reutiliza la misma key (reintento tras error de red)", () => {
    const c = cart([item(1, 1), item(2, 2)]);
    const first = idempotencyKeyFor(7, c);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(idempotencyKeyFor(7, c)).toBe(first);
    // El orden de los items no cambia la firma.
    expect(idempotencyKeyFor(7, cart([item(2, 2), item(1, 1)]))).toBe(first);
  });

  it("otro carrito, otro usuario o un intento cerrado generan una key nueva", () => {
    const c = cart([item(1, 1)]);
    const first = idempotencyKeyFor(7, c);
    expect(idempotencyKeyFor(7, cart([item(1, 2)]))).not.toBe(first);
    const second = idempotencyKeyFor(7, c);
    expect(idempotencyKeyFor(8, c)).not.toBe(second);
    const third = idempotencyKeyFor(7, c);
    clearCheckoutAttempt();
    expect(idempotencyKeyFor(7, c)).not.toBe(third);
  });

  it("la firma incluye cantidad y precio", () => {
    expect(cartSignature(cart([item(1, 1, 100)]))).not.toBe(cartSignature(cart([item(1, 1, 90)])));
  });

  it("solo los errores transitorios conservan la key", () => {
    expect(isRetryableCheckoutError(0, null)).toBe(true);
    expect(isRetryableCheckoutError(503, null)).toBe(true);
    expect(isRetryableCheckoutError(429, null)).toBe(true);
    expect(isRetryableCheckoutError(409, "checkout_en_curso")).toBe(true);
    expect(isRetryableCheckoutError(409, "stock_insuficiente")).toBe(false);
    expect(isRetryableCheckoutError(400, "carrito_vacio")).toBe(false);
  });
});

describe("expandByQuantity (compatibilidad por unidad)", () => {
  it("repite el id por cada unidad y respeta el tope", () => {
    expect(expandByQuantity([item(5, 2), item(9, 1)])).toEqual([5, 5, 9]);
    expect(expandByQuantity([item(5, 100)])).toHaveLength(40);
    expect(expandByQuantity([{ ...item(5, 1), isAvailable: false }, item(6, 1)])).toEqual([6]);
  });
});

describe("stockChanged en tiempo real", () => {
  it("actualiza listas y detalle en el lugar, sin tocar lo que no cambio", () => {
    const qc = new QueryClient();
    const listKey = queryKeys.products.list({ page: 1 });
    const untouched = { id: 2, title: "B", stock: 3 };
    qc.setQueryData(listKey, { items: [{ id: 1, title: "A", stock: 10 }, untouched], totalItems: 2 });
    qc.setQueryData(queryKeys.products.detail(1), { id: 1, title: "A", stock: 10 });

    applyStockChanges(qc, [{ productId: 1, stock: 4 }]);

    const list = qc.getQueryData<{ items: { id: number; stock: number }[] }>(listKey);
    expect(list?.items[0].stock).toBe(4);
    expect(list?.items[1]).toBe(untouched);
    expect(qc.getQueryData<{ stock: number }>(queryKeys.products.detail(1))?.stock).toBe(4);
  });

  it("recarga el carrito solo si una unidad quedo sin stock", () => {
    const qc = new QueryClient();
    qc.setQueryData(queryKeys.cart(), cart([item(1, 3)]));
    applyStockChanges(qc, [{ productId: 1, stock: 5 }]);
    expect(qc.getQueryState(queryKeys.cart())?.isInvalidated).toBe(false);
    applyStockChanges(qc, [{ productId: 1, stock: 2 }]);
    expect(qc.getQueryState(queryKeys.cart())?.isInvalidated).toBe(true);
  });
});

describe("acciones de pedido por hipermedia", () => {
  it("solo ofrece las transiciones que vienen en _links, en orden", () => {
    const link = { href: "/api/orders/1/status", method: "PATCH", title: null };
    expect(availableTransitions({ _links: { cancel: link, pay: link, self: link } })).toEqual(["pay", "cancel"]);
    expect(availableTransitions({ _links: null })).toEqual([]);
  });
});

describe("safeReturnTo", () => {
  it("solo acepta rutas internas y evita volver a /login", () => {
    expect(safeReturnTo("/cart")).toBe("/cart");
    expect(safeReturnTo("https://evil.com")).toBe("/");
    expect(safeReturnTo("//evil.com")).toBe("/");
    expect(safeReturnTo("/\\evil.com")).toBe("/");
    expect(safeReturnTo("/login?return=/x")).toBe("/");
    expect(safeReturnTo(null)).toBe("/");
  });
});
