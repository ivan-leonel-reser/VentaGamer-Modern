import { api } from "../../lib/api";
import { extensionList, toApiError } from "../../lib/errors";
import type { Cart, Order, OrderPage, OrderStatus } from "./cart.types";

export const getCart = async (): Promise<Cart> => (await api.get<Cart>("/cart")).data;

export const addItem = async (productId: number, quantity = 1): Promise<Cart> =>
  (await api.post<Cart>("/cart/items", { productId, quantity })).data;

/**
 * Cambia la cantidad con JSON Merge Patch (RFC 7396). Si otra request del
 * mismo usuario tiene el carrito tomado (409 `carrito_ocupado`) se reintenta
 * UNA vez tras una pausa corta; el resto de los errores sube tal cual
 * (`producto_no_disponible`, `cantidad_invalida`, `cantidad_maxima`).
 */
export async function updateItem(cartItemId: number, quantity: number): Promise<Cart> {
  const send = async () =>
    (
      await api.patch<Cart>(
        `/cart/items/${cartItemId}`,
        { quantity },
        { headers: { "Content-Type": "application/merge-patch+json" } }
      )
    ).data;
  try {
    return await send();
  } catch (err) {
    const apiError = toApiError(err);
    if (apiError.status !== 409 || apiError.code !== "carrito_ocupado") throw err;
    await new Promise((resolve) => setTimeout(resolve, 300));
    return send();
  }
}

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

export type OrderListParams = { page?: number; pageSize?: number };

function toOrderPage(items: Order[], headers: Record<string, unknown>, page: number, pageSize: number): OrderPage {
  const header = headers["x-total-count"];
  const parsed = Number(Array.isArray(header) ? header[0] : header);
  const totalItems = Number.isFinite(parsed) && header !== undefined ? parsed : items.length;
  return { items, totalItems, page, pageSize, totalPages: Math.max(1, Math.ceil(totalItems / pageSize)) };
}

/** Mis compras, paginadas (total en `X-Total-Count`). */
export async function getMyOrders({ page = 1, pageSize = 12 }: OrderListParams = {}): Promise<OrderPage> {
  const res = await api.get<Order[]>("/orders/mine", { params: { page, pageSize } });
  return toOrderPage(res.data, res.headers as Record<string, unknown>, page, pageSize);
}

export type AdminOrderListParams = OrderListParams & { username?: string; status?: OrderStatus };

/** Todos los pedidos (`orders.read.all`), con filtros de usuario y estado. */
export async function getAllOrders({
  username,
  status,
  page = 1,
  pageSize = 20,
}: AdminOrderListParams = {}): Promise<OrderPage> {
  const res = await api.get<Order[]>("/orders", {
    params: { username: username || undefined, status: status || undefined, page, pageSize },
  });
  return toOrderPage(res.data, res.headers as Record<string, unknown>, page, pageSize);
}

/**
 * Cambia el estado de un pedido con control de concurrencia optimista:
 * `If-Match` lleva la version que el usuario estaba viendo. Errores:
 * 412 `version_desactualizada`, 409 `transicion_invalida`,
 * 403 `transicion_no_permitida`.
 */
export async function changeOrderStatus(
  orderId: number,
  status: OrderStatus,
  version: string,
  note?: string
): Promise<Order> {
  const res = await api.patch<Order>(
    `/orders/${orderId}/status`,
    { status, note: note?.trim() || undefined },
    { headers: { "If-Match": `"${version}"` } }
  );
  return res.data;
}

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
