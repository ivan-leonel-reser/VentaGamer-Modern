export type CartItem = {
  cartItemId: number;
  productId: number;
  productTitle: string;
  category: string;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  /**
   * `false` ⇒ el producto fue dado de baja del catálogo (bug M1). El item
   * sigue en el carrito pero el checkout lo rechaza con 409, así que la UI
   * lo marca y bloquea la compra hasta que se lo elimine.
   */
  isAvailable: boolean;
};

export type Cart = {
  id: number;
  items: CartItem[];
  total: number;
};

export type OrderItem = {
  productId: number;
  productTitle: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
};

export type OrderStatus = "Placed" | "Paid" | "Shipped" | "Delivered" | "Cancelled";

export const ORDER_STATUSES: OrderStatus[] = ["Placed", "Paid", "Shipped", "Delivered", "Cancelled"];

export type OrderStatusChange = {
  from: OrderStatus | null;
  to: OrderStatus;
  changedAtUtc: string;
  changedBy: string | null;
  note: string | null;
};

/** Hipermedia (HATEOAS): un link presente = una accion que ESTE usuario puede hacer. */
export type OrderLink = { href: string; method: string; title: string | null };

export type OrderLinks = {
  self?: OrderLink;
  pdf?: OrderLink;
  pay?: OrderLink;
  ship?: OrderLink;
  deliver?: OrderLink;
  cancel?: OrderLink;
};

export type Order = {
  id: number;
  orderNumber: string;
  placedAtUtc: string;
  total: number;
  customerUsername: string;
  items: OrderItem[];
  status: OrderStatus;
  statusHistory: OrderStatusChange[];
  allowedTransitions: OrderStatus[];
  /** rowversion en base64: va en `If-Match` al cambiar el estado. */
  version: string;
  _links?: OrderLinks | null;
};

/** Pagina de un listado paginado por headers (`X-Total-Count` + `Link`). */
export type OrderPage = {
  items: Order[];
  totalItems: number;
  page: number;
  pageSize: number;
  totalPages: number;
};
