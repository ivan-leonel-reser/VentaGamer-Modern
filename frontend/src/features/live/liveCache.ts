import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../lib/queryKeys";
import type { Cart } from "../cart/cart.types";

export type StockChange = { productId: number; stock: number };

type WithStock = { id: number; stock: number };

function isProduct(value: unknown): value is WithStock {
  return typeof value === "object" && value !== null && "id" in value && "stock" in value;
}

/**
 * Aplica cambios de stock del hub a TODAS las caches de productos (listas
 * paginadas del catalogo y del admin, destacados y detalle) con
 * `setQueriesData`: cero requests, la UI se actualiza en el lugar.
 *
 * El carrito no trae stock: si alguna unidad del carrito quedo sin cubrir
 * se pide UNA recarga del carrito (no un refetch masivo).
 */
export function applyStockChanges(qc: QueryClient, changes: StockChange[]): void {
  if (changes.length === 0) return;
  const byId = new Map(changes.map((c) => [c.productId, c.stock]));

  qc.setQueriesData({ queryKey: queryKeys.products.all() }, (data: unknown) => {
    if (isProduct(data)) {
      const stock = byId.get(data.id);
      return stock === undefined || stock === data.stock ? data : { ...data, stock };
    }
    if (typeof data === "object" && data !== null && Array.isArray((data as { items?: unknown }).items)) {
      const page = data as { items: unknown[] };
      let touched = false;
      const items = page.items.map((item) => {
        if (!isProduct(item)) return item;
        const stock = byId.get(item.id);
        if (stock === undefined || stock === item.stock) return item;
        touched = true;
        return { ...item, stock };
      });
      return touched ? { ...page, items } : data;
    }
    return data;
  });

  const cart = qc.getQueryData<Cart>(queryKeys.cart());
  const affected = cart?.items.some((item) => {
    const stock = byId.get(item.productId);
    return stock !== undefined && stock < item.quantity;
  });
  if (affected) void qc.invalidateQueries({ queryKey: queryKeys.cart() });
}

/** Un pedido cambio de estado: se invalida ese pedido y los listados. */
export function applyOrderChanged(qc: QueryClient, orderId: number): void {
  void qc.invalidateQueries({ queryKey: queryKeys.orders.detail(orderId) });
  void qc.invalidateQueries({ queryKey: queryKeys.orders.mine() });
  void qc.invalidateQueries({ queryKey: queryKeys.orders.admin() });
}
