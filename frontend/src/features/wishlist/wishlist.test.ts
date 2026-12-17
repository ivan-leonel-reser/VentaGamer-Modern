import { describe, expect, it } from "vitest";
import { cleanBuildName, normalizeBuildItems } from "../builds/builds.api";
import { toggledList } from "./useWishlist";
import { parseTargetPrice, reachedTarget } from "./wishlist.api";
import type { WishlistItem } from "./wishlist.api";

const item = (productId: number, extra: Partial<WishlistItem> = {}): WishlistItem => ({
  productId,
  title: `Producto ${productId}`,
  category: "Procesadores",
  imageUrl: null,
  price: 100,
  stock: 3,
  isActive: true,
  notifyPriceDrop: true,
  notifyBackInStock: true,
  targetPrice: null,
  addedAtUtc: "2026-11-27T12:00:00Z",
  ...extra,
});

describe("lista de deseos", () => {
  it("parseTargetPrice acepta coma decimal y descarta vacios, ceros y basura", () => {
    expect(parseTargetPrice("149,90")).toBe(149.9);
    expect(parseTargetPrice(" 150 ")).toBe(150);
    expect(parseTargetPrice("")).toBeNull();
    expect(parseTargetPrice("0")).toBeNull();
    expect(parseTargetPrice("-5")).toBeNull();
    expect(parseTargetPrice("abc")).toBeNull();
  });

  it("reachedTarget solo con objetivo definido y precio igual o menor", () => {
    expect(reachedTarget({ price: 100, targetPrice: null })).toBe(false);
    expect(reachedTarget({ price: 100, targetPrice: 120 })).toBe(true);
    expect(reachedTarget({ price: 100, targetPrice: 100 })).toBe(true);
    expect(reachedTarget({ price: 100, targetPrice: 80 })).toBe(false);
  });

  it("toggledList: la baja saca el item y el alta agrega un placeholder sin duplicar", () => {
    const list = [item(1), item(2)];
    expect(toggledList(list, 1, "x", true).map((i) => i.productId)).toEqual([2]);
    const added = toggledList(list, 3, "Nuevo", false);
    expect(added.map((i) => i.productId)).toEqual([1, 2, 3]);
    expect(added[2].title).toBe("Nuevo");
    expect(toggledList(list, 2, "x", false)).toBe(list);
  });
});

describe("armados guardados", () => {
  it("normalizeBuildItems agrupa repetidos y descarta cantidades invalidas", () => {
    expect(
      normalizeBuildItems([
        { productId: 21, quantity: 1 },
        { productId: 22, quantity: 0 },
        { productId: 21, quantity: 2 },
        { productId: -1, quantity: 1 },
        { productId: 23, quantity: 1.7 },
      ])
    ).toEqual([
      { productId: 21, quantity: 3 },
      { productId: 23, quantity: 1 },
    ]);
  });

  it("cleanBuildName colapsa espacios y corta al maximo", () => {
    expect(cleanBuildName("  Mi   gamer  ")).toBe("Mi gamer");
    expect(cleanBuildName("x".repeat(200))).toHaveLength(80);
  });
});
