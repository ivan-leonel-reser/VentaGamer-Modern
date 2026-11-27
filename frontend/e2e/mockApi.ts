import type { Page, Request, Route } from "@playwright/test";

/**
 * Backend simulado con `page.route`: mismo contrato que la API real
 * (ProblemDetails, AuthResponse, Idempotency-Key, paginados).
 * Guarda lo que el test necesita verificar (requests de checkout, etc.).
 */

export const USER = {
  id: 7,
  username: "cliente",
  roleName: "User",
  languageCode: "es",
  permissions: ["products.read", "cart.use", "orders.read.own", "config.read"],
};

export const PRODUCTS = [
  { id: 11, title: "Teclado mecánico HyperKey", category: "Peripheral", price: 89.9, stock: 5, imageUrl: null, isActive: true, spec: null },
  { id: 12, title: "Mouse inalámbrico Pulse", category: "Peripheral", price: 49.5, stock: 8, imageUrl: null, isActive: true, spec: null },
  { id: 13, title: "Monitor 27\" 165 Hz", category: "Monitor", price: 299, stock: 0, imageUrl: null, isActive: true, spec: null },
];

type CartItem = {
  cartItemId: number;
  productId: number;
  productTitle: string;
  category: string;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  isAvailable: boolean;
};

export type MockState = {
  loggedIn: boolean;
  cart: CartItem[];
  checkoutRequests: { key: string | null; at: number }[];
  /** Respuestas forzadas para los proximos checkouts (status HTTP). */
  checkoutFailures: number[];
  orders: Map<number, Record<string, unknown>>;
  unhandled: string[];
};

const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body), headers });

const problem = (route: Route, status: number, error: string, detail: string) =>
  route.fulfill({
    status,
    contentType: "application/problem+json",
    body: JSON.stringify({ type: `https://ventagamer.dev/errors/${error}`, title: detail, status, detail, error }),
  });

function auth() {
  return { accessToken: "token-de-prueba", expiresAtUtc: new Date(Date.now() + 30 * 60_000).toISOString(), user: USER };
}

function cartBody(state: MockState) {
  return { id: 1, items: state.cart, total: Number(state.cart.reduce((s, i) => s + i.lineTotal, 0).toFixed(2)) };
}

function orderFrom(state: MockState, id: number) {
  const now = new Date().toISOString();
  const link = (href: string, method: string, title: string) => ({ href, method, title });
  return {
    id,
    orderNumber: `VG-${String(id).padStart(6, "0")}`,
    placedAtUtc: now,
    total: cartBody(state).total,
    customerUsername: USER.username,
    items: state.cart.map(({ productId, productTitle, unitPrice, quantity, lineTotal }) => ({
      productId,
      productTitle,
      unitPrice,
      quantity,
      lineTotal,
    })),
    status: "Placed",
    statusHistory: [{ from: null, to: "Placed", changedAtUtc: now, changedBy: USER.username, note: null }],
    allowedTransitions: ["Cancelled"],
    version: "AAAAAAAAB9E=",
    _links: {
      self: link(`/api/orders/${id}`, "GET", "Ver pedido"),
      pdf: link(`/api/orders/${id}/pdf`, "GET", "Descargar comprobante"),
      cancel: link(`/api/orders/${id}/status`, "PATCH", "Cancelar pedido"),
    },
  };
}

async function handle(route: Route, request: Request, state: MockState) {
  const url = new URL(request.url());
  const path = url.pathname.replace(/^\/api/, "");
  const method = request.method();
  const key = `${method} ${path}`;

  // --- auth ---
  if (key === "POST /auth/refresh")
    return state.loggedIn ? json(route, 200, auth()) : problem(route, 401, "refresh_invalido", "Sesión vencida");
  if (key === "POST /auth/login") {
    state.loggedIn = true;
    return json(route, 200, auth());
  }
  if (key === "POST /auth/logout") {
    state.loggedIn = false;
    return route.fulfill({ status: 204 });
  }
  if (key === "GET /auth/me") return json(route, 200, USER);

  // --- i18n / catalogo ---
  if (path.startsWith("/i18n/translations/")) return json(route, 200, {});
  if (key === "GET /products/categories") return json(route, 200, ["Monitor", "Peripheral"]);
  if (key === "GET /products") {
    const search = (url.searchParams.get("search") ?? "").toLowerCase();
    const items = PRODUCTS.filter((p) => p.title.toLowerCase().includes(search));
    return json(route, 200, { items, page: 1, pageSize: 12, totalItems: items.length, totalPages: 1 });
  }
  const productMatch = path.match(/^\/products\/(\d+)$/);
  if (method === "GET" && productMatch) {
    const product = PRODUCTS.find((p) => p.id === Number(productMatch[1]));
    return product ? json(route, 200, product) : problem(route, 404, "producto_no_encontrado", "No existe");
  }

  // --- todo lo demas requiere sesion ---
  const authHeader = request.headers()["authorization"];
  if (!authHeader) return problem(route, 401, "no_autenticado", "Iniciá sesión");

  if (key === "GET /notifications")
    return json(route, 200, { items: [], unreadCount: 0, totalItems: 0, page: 1, pageSize: 20 });
  if (key === "GET /ai/status") return json(route, 200, { available: false });
  if (key === "GET /ai/conversations") return json(route, 200, []);
  if (key === "GET /orders/mine") return json(route, 200, [], { "X-Total-Count": "0" });

  if (key === "GET /cart") return json(route, 200, cartBody(state));
  if (key === "POST /cart/items") {
    const { productId, quantity } = request.postDataJSON() as { productId: number; quantity: number };
    const product = PRODUCTS.find((p) => p.id === productId);
    if (!product) return problem(route, 404, "producto_no_disponible", "No disponible");
    const existing = state.cart.find((i) => i.productId === productId);
    if (existing) {
      existing.quantity += quantity;
      existing.lineTotal = Number((existing.quantity * existing.unitPrice).toFixed(2));
    } else {
      state.cart.push({
        cartItemId: productId * 100,
        productId,
        productTitle: product.title,
        category: product.category,
        imageUrl: null,
        unitPrice: product.price,
        quantity,
        lineTotal: Number((product.price * quantity).toFixed(2)),
        isAvailable: true,
      });
    }
    return json(route, 200, cartBody(state));
  }

  if (key === "POST /orders/checkout") {
    state.checkoutRequests.push({ key: request.headers()["idempotency-key"] ?? null, at: Date.now() });
    // Latencia real: el doble click llega mientras la primera sigue en vuelo.
    await new Promise((r) => setTimeout(r, 400));
    const forced = state.checkoutFailures.shift();
    if (forced) return problem(route, forced, "servicio_no_disponible", "Probá de nuevo en un momento");
    const id = 500 + state.orders.size + 1;
    const order = orderFrom(state, id);
    state.orders.set(id, order);
    state.cart = [];
    return json(route, 201, order, { "Idempotent-Replayed": "false" });
  }
  const orderMatch = path.match(/^\/orders\/(\d+)$/);
  if (method === "GET" && orderMatch) {
    const order = state.orders.get(Number(orderMatch[1]));
    return order
      ? json(route, 200, order, { ETag: `"${String(order.version)}"` })
      : problem(route, 404, "orden_no_encontrada", "No existe");
  }

  state.unhandled.push(key);
  return problem(route, 404, "no_mockeado", `Sin mock: ${key}`);
}

export async function mockApi(page: Page, initial: Partial<MockState> = {}): Promise<MockState> {
  const state: MockState = {
    loggedIn: false,
    cart: [],
    checkoutRequests: [],
    checkoutFailures: [],
    orders: new Map(),
    unhandled: [],
    ...initial,
  };

  // Nada sale a internet (imagenes remotas, etc.).
  await page.route(
    (url) => url.hostname !== "localhost" && url.hostname !== "127.0.0.1",
    (route) => route.abort()
  );
  // Hubs de SignalR (/hubs/live, chat): sin servidor; la app tiene que andar igual.
  await page.route((url) => url.pathname.startsWith("/hubs/"), (route) => route.fulfill({ status: 404 }));
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    (route, request) => handle(route, request, state)
  );
  return state;
}

/** Login por la UI (el formulario real) y vuelta al catalogo. */
export async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/^Nombre de usuario/).fill(USER.username);
  await page.getByLabel(/^Contraseña/).fill("Cliente123!");
  await page.getByRole("button", { name: "Entrar" }).click();
}
