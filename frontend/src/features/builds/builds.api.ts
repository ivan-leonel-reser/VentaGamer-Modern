import { api } from "../../lib/api";
import type { Cart } from "../cart/cart.types";
import type { CheckResponse } from "../compatibility/compatibility.types";

/** Fila de `GET /api/builds`. */
export type SavedBuildSummary = {
  id: number;
  name: string;
  units: number;
  total: number;
  updatedAtUtc: string;
};

export type SavedBuildItem = {
  productId: number;
  title: string;
  category: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  isAvailable: boolean;
};

/** `GET /api/builds/{id}`: el armado + el veredicto del motor de compatibilidad. */
export type SavedBuild = {
  id: number;
  name: string;
  createdAtUtc: string;
  updatedAtUtc: string;
  items: SavedBuildItem[];
  total: number;
  check: CheckResponse;
};

export type BuildItemInput = { productId: number; quantity: number };
export type SaveBuildRequest = { name: string; items: BuildItemInput[] };

export type AddBuildToCartResult = {
  cart: Cart;
  added: number[];
  failed: { productId: number; error: string; message: string }[];
};

/** Largo máximo del nombre (lo valida el backend; el front corta antes). */
export const BUILD_NAME_MAX = 80;

export const getBuilds = async (): Promise<SavedBuildSummary[]> =>
  (await api.get<SavedBuildSummary[]>("/builds")).data;

export const getBuild = async (id: number): Promise<SavedBuild> =>
  (await api.get<SavedBuild>(`/builds/${id}`)).data;

/** 400 `productos_invalidos` / `armado_invalido`, 409 `demasiados_armados`. */
export const createBuild = async (req: SaveBuildRequest): Promise<SavedBuild> =>
  (await api.post<SavedBuild>("/builds", req)).data;

export const updateBuild = async (id: number, req: SaveBuildRequest): Promise<SavedBuild> =>
  (await api.put<SavedBuild>(`/builds/${id}`, req)).data;

export const deleteBuild = async (id: number): Promise<void> => {
  await api.delete(`/builds/${id}`);
};

/** Pasa el armado al carrito (requiere `cart.use`). El resultado puede ser parcial. */
export const addBuildToCart = async (id: number): Promise<AddBuildToCartResult> =>
  (await api.post<AddBuildToCartResult>(`/builds/${id}/add-to-cart`)).data;

/**
 * Agrupa productos repetidos sumando cantidades y descarta cantidades
 * inválidas: el backend rechaza el armado entero (`armado_invalido`) si
 * llega el mismo producto dos veces o una cantidad <= 0.
 */
export function normalizeBuildItems(items: readonly BuildItemInput[]): BuildItemInput[] {
  const byId = new Map<number, number>();
  for (const { productId, quantity } of items) {
    if (!Number.isInteger(productId) || productId <= 0) continue;
    const qty = Math.trunc(quantity);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    byId.set(productId, (byId.get(productId) ?? 0) + qty);
  }
  return [...byId.entries()].map(([productId, quantity]) => ({ productId, quantity }));
}

/** Nombre limpio para mandar (sin espacios de más, cortado al máximo). */
export function cleanBuildName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, BUILD_NAME_MAX);
}
