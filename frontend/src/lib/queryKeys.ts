/**
 * Factory unica de query keys de TanStack Query.
 *
 * Antes cada pantalla armaba sus arrays a mano (`["products", {...}]`,
 * `["product", id]`, `["admin-products"]`...) y las invalidaciones se
 * olvidaban de alguna variante: editar un producto en el admin dejaba el
 * detalle y la home con datos viejos. Ahora todo cuelga de una raiz por
 * dominio y se invalida por prefijo (`queryKeys.products.all()`).
 */

export type ProductListParams = {
  page?: number;
  pageSize?: number;
  search?: string;
  category?: string;
};

export const queryKeys = {
  cart: () => ["cart"] as const,

  products: {
    all: () => ["products"] as const,
    list: (params: ProductListParams) => ["products", "list", params] as const,
    featured: () => ["products", "featured"] as const,
    detail: (id: number) => ["products", "detail", id] as const,
    categories: () => ["products", "categories"] as const,
    admin: (params: ProductListParams) => ["products", "admin", params] as const,
    boughtTogether: (id: number, take: number) => ["products", "bought-together", id, take] as const,
  },

  /** Lista de deseos del usuario (`wishlist.use`). */
  wishlist: {
    all: () => ["wishlist"] as const,
  },

  /** Armados guardados (`wishlist.use`). Sin id = prefijo de todo. */
  builds: {
    all: () => ["builds"] as const,
    list: () => ["builds", "list"] as const,
    detail: (id: number) => ["builds", "detail", id] as const,
  },

  orders: {
    all: () => ["orders"] as const,
    /** Sin pagina = prefijo de todas las paginas (para invalidar). */
    mine: (page?: number) => (page === undefined ? (["orders", "mine"] as const) : (["orders", "mine", page] as const)),
    detail: (id: number) => ["orders", "detail", id] as const,
    admin: (params?: { username?: string; status?: string; page?: number }) =>
      params === undefined ? (["orders", "admin"] as const) : (["orders", "admin", params] as const),
  },

  notifications: {
    all: () => ["notifications"] as const,
    inbox: (unreadOnly = false) => ["notifications", "inbox", { unreadOnly }] as const,
  },

  compatibility: {
    all: () => ["compatibility"] as const,
    recommendations: (focusProductId: number | null, cartKey: string) =>
      ["compatibility", "recommendations", focusProductId, cartKey] as const,
    compatibleWith: (productId: number, type: string | null) =>
      ["compatibility", "compatible-with", productId, type] as const,
    useCases: () => ["compatibility", "use-cases"] as const,
    build: (budget: number, useCase: string, ownedKey: string) =>
      ["compatibility", "build", budget, useCase, ownedKey] as const,
    candidates: (type: string, contextKey: string) =>
      ["compatibility", "candidates", type, contextKey] as const,
    check: (contextKey: string) => ["compatibility", "check", contextKey] as const,
  },

  ai: {
    all: () => ["ai"] as const,
    status: () => ["ai", "status"] as const,
    conversations: () => ["ai", "conversations"] as const,
    messages: (conversationId: number | null) => ["ai", "messages", conversationId] as const,
    config: () => ["ai", "config"] as const,
    /** Propuestas del asistente pendientes de confirmar (human-in-the-loop). */
    actions: () => ["ai", "actions"] as const,
  },

  admin: {
    roles: () => ["admin", "roles"] as const,
    permissions: () => ["admin", "permissions"] as const,
    /** Sin params = prefijo de todas las paginas/busquedas (para invalidar). */
    users: (params?: { search?: string; page?: number; pageSize?: number }) =>
      params === undefined ? (["admin", "users"] as const) : (["admin", "users", params] as const),
  },

  audit: {
    list: (params: Record<string, unknown>) => ["audit", params] as const,
  },

  maintenance: {
    backups: () => ["maintenance", "backups"] as const,
  },
} as const;
