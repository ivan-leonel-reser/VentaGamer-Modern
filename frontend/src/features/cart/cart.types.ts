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

export type Order = {
  id: number;
  orderNumber: string;
  placedAtUtc: string;
  total: number;
  customerUsername: string;
  items: OrderItem[];
};
