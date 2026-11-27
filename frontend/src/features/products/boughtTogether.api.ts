import { api } from "../../lib/api";
import type { Product } from "./product.types";

/** `GET /api/products/{id}/bought-together` (co-ocurrencia en pedidos). */
export type BoughtTogetherItem = { product: Product; sharedOrders: number; confidence: number };
export type BoughtTogetherResponse = { productId: number; basedOnOrders: number; items: BoughtTogetherItem[] };

export async function getBoughtTogether(productId: number, take = 4): Promise<BoughtTogetherResponse> {
  const { data } = await api.get<BoughtTogetherResponse>(`/products/${productId}/bought-together`, {
    params: { take },
  });
  return data;
}

/** Solo productos activos, de mayor a menor confianza (el backend ya ordena; esto lo garantiza). */
export function visibleBoughtTogether(response: BoughtTogetherResponse | undefined): BoughtTogetherItem[] {
  return [...(response?.items ?? [])]
    .filter((item) => item.product.isActive)
    .sort((a, b) => b.confidence - a.confidence || b.sharedOrders - a.sharedOrders);
}
