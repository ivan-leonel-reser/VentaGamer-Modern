import type { Order, OrderLinks, OrderStatus } from "../cart/cart.types";

export type StatusTone = "cyan" | "magenta" | "green" | "red" | "muted";

export const STATUS_TONE: Record<OrderStatus, StatusTone> = {
  Placed: "cyan",
  Paid: "magenta",
  Shipped: "cyan",
  Delivered: "green",
  Cancelled: "red",
};

/** Link de hipermedia → estado al que lleva (`PATCH /orders/{id}/status`). */
export const LINK_TARGET = {
  pay: "Paid",
  ship: "Shipped",
  deliver: "Delivered",
  cancel: "Cancelled",
} as const satisfies Record<string, OrderStatus>;

export type TransitionLink = keyof typeof LINK_TARGET;

const ORDER: TransitionLink[] = ["pay", "ship", "deliver", "cancel"];

/**
 * Acciones disponibles para ESTE usuario, segun los `_links` que manda el
 * backend (la UI no decide permisos ni la maquina de estados por su cuenta).
 */
export function availableTransitions(order: Pick<Order, "_links">): TransitionLink[] {
  const links: OrderLinks = order._links ?? {};
  return ORDER.filter((rel) => !!links[rel]);
}
