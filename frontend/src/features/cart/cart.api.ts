import { api } from "../../lib/api";
import { extensionList, toApiError } from "../../lib/errors";
import type { Cart, Order } from "./cart.types";

export const getCart = async (): Promise<Cart> => (await api.get<Cart>("/cart")).data;

export const addItem = async (productId: number, quantity = 1): Promise<Cart> =>
  (await api.post<Cart>("/cart/items", { productId, quantity })).data;

export const updateItem = async (cartItemId: number, quantity: number): Promise<Cart> =>
  (await api.put<Cart>(`/cart/items/${cartItemId}`, { quantity })).data;

export const removeItem = async (cartItemId: number): Promise<Cart> =>
  (await api.delete<Cart>(`/cart/items/${cartItemId}`)).data;

export const clearCart = async (): Promise<void> => {
  await api.delete("/cart");
};

export type CheckoutResult = {
  order: Order;
  /**
   * `true` si el backend devolvio una orden YA creada con esta misma
   * Idempotency-Key (header `Idempotent-Replayed: true`): el primer intento
   * habia llegado aunque la respuesta se perdio en el camino.
   */
  replayed: boolean;
};

/**
 * `POST /orders/checkout` idempotente. La key la genera el llamador UNA vez
 * por intento de compra (ver `checkoutAttempt.ts`) y se reutiliza si el
 * usuario reintenta el mismo carrito despues de un error de red.
 */
export async function checkout(idempotencyKey: string): Promise<CheckoutResult> {
  const res = await api.post<Order>("/orders/checkout", undefined, {
    headers: { "Idempotency-Key": idempotencyKey },
  });
  const replayed = String(res.headers["idempotent-replayed"] ?? "").toLowerCase() === "true";
  return { order: res.data, replayed };
}

export const getOrder = async (id: number): Promise<Order> =>
  (await api.get<Order>(`/orders/${id}`)).data;

export const getMyOrders = async (): Promise<Order[]> =>
  (await api.get<Order[]>("/orders/mine")).data;

export const getAllOrders = async (username?: string): Promise<Order[]> =>
  (await api.get<Order[]>("/orders", { params: { username } })).data;

export const downloadOrderPdf = async (id: number): Promise<Blob> => {
  const res = await api.get(`/orders/${id}/pdf`, { responseType: "blob" });
  return res.data as Blob;
};

/* ------------------------------------------------------------------ *
 * Errores de checkout (ProblemDetails, extension `products` opcional):
 *   409 error:"productos_no_disponibles" | "stock_insuficiente" (+ products)
 *   409 error:"checkout_en_curso"   ← otra request con la misma key en vuelo
 *   422 error:"idempotency_key_reutilizada" ← misma key, carrito distinto
 *   400 error:"carrito_vacio"
 *   500 error:"error_persistencia"  ← sin detalle interno, a proposito
 * ------------------------------------------------------------------ */

export type CheckoutError = {
  /** Codigo de maquina (`error`), o `null` si no vino. */
  code: string | null;
  status: number;
  /** Texto listo para mostrar (traducido si el codigo es conocido). */
  message: string;
  /** Productos afectados cuando el backend los informa. */
  products: string[];
};

export function toCheckoutError(err: unknown): CheckoutError {
  const apiError = toApiError(err);
  return {
    code: apiError.code,
    status: apiError.status,
    message: apiError.message,
    products: extensionList(apiError, "products"),
  };
}
