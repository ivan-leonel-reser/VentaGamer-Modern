import { api } from "../../lib/api";

/** Item de `GET /api/wishlist` (verificado contra la API de desarrollo). */
export type WishlistItem = {
  productId: number;
  title: string;
  category: string;
  imageUrl: string | null;
  price: number;
  stock: number;
  isActive: boolean;
  notifyPriceDrop: boolean;
  notifyBackInStock: boolean;
  /** Precio objetivo: el agente vigía avisa cuando el precio baja de este valor. */
  targetPrice: number | null;
  addedAtUtc: string;
};

/** Qué vigila el agente para ese producto. Todo opcional en el alta. */
export type WishlistWatch = {
  notifyPriceDrop?: boolean;
  notifyBackInStock?: boolean;
  targetPrice?: number | null;
};

export const getWishlist = async (): Promise<WishlistItem[]> =>
  (await api.get<WishlistItem[]>("/wishlist")).data;

/**
 * Alta o edición (idempotente): 201 si se agregó, 200 si ya estaba
 * (en ese caso se actualizan los avisos con lo que venga en el body).
 */
export async function putWishlistItem(
  productId: number,
  watch: WishlistWatch = {}
): Promise<{ created: boolean; item: WishlistItem | null }> {
  const res = await api.put<WishlistItem | "">(`/wishlist/${productId}`, watch);
  const item = res.data && typeof res.data === "object" ? res.data : null;
  return { created: res.status === 201, item };
}

/** Baja idempotente (204 aunque no estuviera). */
export async function deleteWishlistItem(productId: number): Promise<void> {
  await api.delete(`/wishlist/${productId}`);
}

/** Normaliza el precio objetivo que escribe el usuario: vacío o inválido ⇒ sin objetivo. */
export function parseTargetPrice(input: string): number | null {
  const trimmed = input.trim().replace(",", ".");
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
}

/** `true` si el precio actual ya alcanzó el objetivo (el agente debería avisar). */
export function reachedTarget(item: Pick<WishlistItem, "price" | "targetPrice">): boolean {
  return item.targetPrice !== null && item.targetPrice > 0 && item.price <= item.targetPrice;
}
