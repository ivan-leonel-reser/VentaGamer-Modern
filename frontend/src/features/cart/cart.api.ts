import axios from "axios";
import { api } from "../../lib/api";
import { toApiError } from "../../lib/errors";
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

export const checkout = async (): Promise<Order> =>
  (await api.post<Order>("/orders/checkout")).data;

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
 * Errores de checkout
 *
 * `POST /orders/checkout` responde:
 *   409 { error: "productos_no_disponibles", products: string[] }
 *   409 { error: "stock_insuficiente",       products: string[] }
 *   400 { error: "carrito_vacio" }
 *   500 { error: "error_persistencia" }  ← sin detalle interno, a propósito
 * ------------------------------------------------------------------ */

export type CheckoutErrorKind =
  | "productos_no_disponibles"
  | "stock_insuficiente"
  | "carrito_vacio"
  | "error_persistencia"
  | "desconocido";

export type CheckoutError = {
  kind: CheckoutErrorKind;
  /** Texto listo para mostrar (sin jerga interna). */
  message: string;
  /** Productos afectados cuando el backend los informa. */
  products: string[];
};

const KNOWN_KINDS: CheckoutErrorKind[] = [
  "productos_no_disponibles",
  "stock_insuficiente",
  "carrito_vacio",
  "error_persistencia",
];

const FRIENDLY: Record<CheckoutErrorKind, string> = {
  productos_no_disponibles:
    "Hay productos que ya no están disponibles en el catálogo. Sacalos del carrito para poder confirmar.",
  stock_insuficiente:
    "No queda stock suficiente para completar la compra. Ajustá las cantidades e intentá de nuevo.",
  carrito_vacio: "Tu carrito está vacío.",
  error_persistencia:
    "No pudimos confirmar la compra. No se descontó stock ni se generó ninguna orden: probá de nuevo en unos segundos.",
  desconocido: "No pudimos confirmar la compra.",
};

/** Normaliza el error de checkout a algo mostrable, con la lista de productos. */
export function toCheckoutError(err: unknown): CheckoutError {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as
      | { error?: string; message?: string; products?: unknown }
      | undefined;
    const raw = data?.error ?? "";
    const kind =
      (KNOWN_KINDS.find((k) => k === raw) as CheckoutErrorKind | undefined) ??
      "desconocido";
    const products = Array.isArray(data?.products)
      ? data.products.filter((p): p is string => typeof p === "string")
      : [];

    // En 500 ignoramos a propósito cualquier `message` del server.
    const message =
      kind === "error_persistencia" || kind === "desconocido"
        ? FRIENDLY[kind]
        : data?.message?.trim() || FRIENDLY[kind];

    return { kind, message, products };
  }
  return { kind: "desconocido", message: toApiError(err).message, products: [] };
}
