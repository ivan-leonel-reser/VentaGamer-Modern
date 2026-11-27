import { describe, expect, it } from "vitest";
import { visibleBoughtTogether } from "./boughtTogether.api";
import type { Product } from "./product.types";

const product = (id: number, isActive = true): Product =>
  ({ id, title: `P${id}`, category: "Consolas", price: 10, stock: 1, imageUrl: null, isActive, spec: null }) as Product;

describe("comprados juntos", () => {
  it("oculta inactivos y ordena por confianza", () => {
    const visible = visibleBoughtTogether({
      productId: 20,
      basedOnOrders: 4,
      items: [
        { product: product(1), sharedOrders: 1, confidence: 0.25 },
        { product: product(2, false), sharedOrders: 3, confidence: 0.75 },
        { product: product(3), sharedOrders: 2, confidence: 0.5 },
      ],
    });
    expect(visible.map((i) => i.product.id)).toEqual([3, 1]);
  });

  it("sin respuesta no muestra nada (la seccion se oculta)", () => {
    expect(visibleBoughtTogether(undefined)).toEqual([]);
    expect(visibleBoughtTogether({ productId: 20, basedOnOrders: 0, items: [] })).toEqual([]);
  });
});
