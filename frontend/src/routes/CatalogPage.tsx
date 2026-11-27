import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { addItem } from "../features/cart/cart.api";
import {
  CATALOG_FILTER_TYPES,
  COMPONENT_TYPE_CATEGORY,
  COMPONENT_TYPE_SHORT,
} from "../features/compatibility/componentTypes";
import { getCategories, getProducts } from "../features/products/product.api";
import type { Product } from "../features/products/product.types";
import { useAuthStore } from "../features/auth/auth.store";
import { toErrorMessage } from "../lib/errors";
import { formatPrice } from "../lib/format";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import { Field } from "../components/ui/Field";
import { PageHeader } from "../components/ui/PageHeader";
import { Pagination } from "../components/ui/Pagination";
import { ProductImage } from "../components/ui/ProductImage";
import { Spinner } from "../components/ui/Spinner";
import { useToast } from "../components/ui/toastContext";

const PAGE_SIZE = 12;

export function CatalogPage() {
  /**
   * Mejora 1.8: `search`, `category` y `page` viven en la URL. El back del
   * navegador, F5 y compartir un link ahora conservan los filtros.
   */
  const [searchParams, setSearchParams] = useSearchParams();
  const category = searchParams.get("category") ?? undefined;
  const urlSearch = searchParams.get("search") ?? "";
  const page = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);

  const [searchInput, setSearchInput] = useState(urlSearch);
  // Mejora 6.1: la búsqueda dispara sola; el botón queda como confirmación.
  const debouncedSearch = useDebouncedValue(searchInput.trim(), 350);
  const [quantities, setQuantities] = useState<Record<number, number>>({});

  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  /**
   * Escribe los filtros en la URL sin ensuciarla con claves vacías.
   * `replace` para lo que se tipea (si no, cada tecla deja una entrada en el
   * historial) y push para categoría y paginación, que sí son navegación.
   */
  const applyParams = useCallback(
    (
      next: { search?: string; category?: string; page?: number },
      options: { replace?: boolean } = {}
    ) => {
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          const set = (key: string, value: string | undefined) => {
            if (value) params.set(key, value);
            else params.delete(key);
          };
          if ("search" in next) set("search", next.search?.trim() || undefined);
          if ("category" in next) set("category", next.category || undefined);
          const nextPage = next.page ?? 1;
          set("page", nextPage > 1 ? String(nextPage) : undefined);
          return params;
        },
        { replace: options.replace ?? false }
      );
    },
    [setSearchParams]
  );

  /**
   * El input debounceado empuja la URL (y con ella el queryKey).
   *
   * Se compara contra lo ÚLTIMO que empujamos, no contra la URL: al tocar
   * "Limpiar" la URL queda vacía al instante pero el debounce todavía trae el
   * texto viejo, y comparando contra la URL lo volvía a escribir por 350 ms.
   */
  const lastPushedSearch = useRef(urlSearch);
  useEffect(() => {
    if (debouncedSearch === lastPushedSearch.current) return;
    lastPushedSearch.current = debouncedSearch;
    applyParams({ search: debouncedSearch, page: 1 }, { replace: true });
  }, [debouncedSearch, applyParams]);

  /** Cambia el input y da por aplicado ese valor (corta el debounce pendiente). */
  function commitSearch(value: string) {
    const trimmed = value.trim();
    setSearchInput(value);
    lastPushedSearch.current = trimmed;
    return trimmed;
  }

  const productsQuery = useQuery({
    queryKey: ["products", { page, search: urlSearch, category }],
    queryFn: () =>
      getProducts({ page, pageSize: PAGE_SIZE, search: urlSearch, category }),
    placeholderData: (prev) => prev,
  });

  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: getCategories,
    staleTime: 5 * 60 * 1000,
  });

  const addMut = useMutation({
    mutationFn: ({ productId, quantity }: { productId: number; quantity: number }) =>
      addItem(productId, quantity),
    onSuccess: (cart, variables) => {
      queryClient.setQueryData(["cart"], cart);
      setQuantities((prev) => ({ ...prev, [variables.productId]: 1 }));
      toast.success(
        variables.quantity === 1
          ? "Loot agregado al inventario"
          : `${variables.quantity} unidades agregadas al inventario`,
        { title: "CARRITO" }
      );
    },
    onError: (err) => toast.error(toErrorMessage(err), { title: "CARRITO" }),
  });

  const items = useMemo(() => productsQuery.data?.items ?? [], [productsQuery.data]);

  /** Mejora 1.1: la lista ya tiene el producto — el detalle abre instantáneo. */
  function prefetchProduct(product: Product) {
    queryClient.setQueryData(["product", product.id], product);
  }

  function quantityFor(product: Product): number {
    const raw = quantities[product.id] ?? 1;
    return Math.min(Math.max(1, raw), Math.max(1, product.stock));
  }

  function stepQuantity(product: Product, delta: number) {
    setQuantities((prev) => {
      const current = prev[product.id] ?? 1;
      const next = Math.min(Math.max(1, current + delta), Math.max(1, product.stock));
      return { ...prev, [product.id]: next };
    });
  }

  function handleAddToCart(product: Product) {
    if (!user) {
      navigate(`/login?return=${encodeURIComponent("/cart")}`);
      return;
    }
    if (!hasPermission("cart.use")) {
      toast.error("Tu rol no puede comprar", { title: "CARRITO" });
      return;
    }
    addMut.mutate({ productId: product.id, quantity: quantityFor(product) });
  }

  const hasFilters = !!urlSearch || !!category;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="// CATALOGO"
        title="Arsenal disponible"
        subtitle={
          productsQuery.data
            ? `${productsQuery.data.totalItems} items detectados en el sistema`
            : "Sincronizando inventario..."
        }
      />

      {/* Search bar */}
      <form
        className="flex flex-wrap gap-3 items-end"
        onSubmit={(e) => {
          e.preventDefault();
          applyParams({ search: commitSearch(searchInput), page: 1 });
        }}
      >
        <Field label="Búsqueda" className="flex-1 min-w-[260px]">
          {(control) => (
            <div className="relative">
              <span
                aria-hidden
                className="absolute left-3 top-1/2 -translate-y-1/2 text-neon-cyan font-mono text-sm pointer-events-none"
              >
                ⌕
              </span>
              <input
                {...control}
                type="search"
                placeholder="Buscar producto..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="input !pl-9"
              />
            </div>
          )}
        </Field>
        <Field label="Categoría" className="min-w-[200px]">
          <select
            value={category ?? ""}
            onChange={(e) =>
              applyParams({ category: e.target.value || undefined, page: 1 })
            }
            className="input"
          >
            <option value="">Todas</option>
            {categoriesQuery.data?.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
        <Button variant="primary" type="submit">
          ▶ Buscar
        </Button>
        {hasFilters && (
          <Button
            variant="ghost"
            type="button"
            onClick={() => {
              commitSearch("");
              applyParams({ search: "", category: undefined, page: 1 });
            }}
          >
            Limpiar
          </Button>
        )}
      </form>

      {/*
        Filtro por tipo de componente (docs §5).

        `GET /api/products` NO acepta `componentType` (verificado: lo ignora y
        devuelve los 105 productos), así que cada chip traduce el tipo a su
        categoría y reusa el filtro `category`, que sí es server-side y exacto.
        Ventaja sobre irse a `/compatibility/candidates`: no se pierde la
        paginación ni la búsqueda por texto.
      */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-muted mr-1">
          Tipo:
        </span>
        <button
          type="button"
          onClick={() => applyParams({ category: undefined, page: 1 })}
          className={`chip ${category ? "chip-muted" : ""}`}
          aria-pressed={!category}
        >
          Todos
        </button>
        {CATALOG_FILTER_TYPES.map((type) => {
          const typeCategory = COMPONENT_TYPE_CATEGORY[type];
          const active = category === typeCategory;
          return (
            <button
              key={type}
              type="button"
              onClick={() =>
                applyParams({
                  category: active ? undefined : typeCategory,
                  page: 1,
                })
              }
              className={`chip ${active ? "chip-magenta" : "chip-muted"}`}
              aria-pressed={active}
            >
              {COMPONENT_TYPE_SHORT[type]}
            </button>
          );
        })}
      </div>

      {/* Active filter chips */}
      {hasFilters && (
        <div className="flex flex-wrap gap-2">
          {urlSearch && <Chip tone="cyan">QUERY · {urlSearch}</Chip>}
          {category && <Chip tone="magenta">CAT · {category}</Chip>}
        </div>
      )}

      {productsQuery.isLoading && (
        <div className="py-16 flex justify-center">
          <Spinner label="cargando_inventario" />
        </div>
      )}

      {productsQuery.isError && (
        <EmptyState
          icon="⚠"
          title="Error de conexión"
          description="No se pudo cargar el catálogo. Probá de nuevo en unos segundos."
          action={
            <Button variant="primary" onClick={() => productsQuery.refetch()}>
              ↻ Reintentar
            </Button>
          }
        />
      )}

      {productsQuery.data && items.length === 0 && (
        <EmptyState
          icon="∅"
          title="Sin resultados"
          description="No hay productos que coincidan con esos filtros. Probá relajar la búsqueda."
        />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 stagger">
        {items.map((p) => {
          const outOfStock = p.stock === 0;
          const lowStock = p.stock > 0 && p.stock < 5;
          // Mejora 1.9: el spinner afecta SOLO al botón que se tocó.
          const adding = addMut.isPending && addMut.variables?.productId === p.id;
          const qty = quantityFor(p);
          // Specs clave que ya vienen formateadas en el `spec` embebido
          // (socket, tipo de memoria, VRAM…). Las 3 primeras alcanzan.
          const specChips = (p.spec?.chips ?? []).slice(0, 3);
          return (
            <article
              key={p.id}
              className="panel corners group flex flex-col overflow-hidden"
              style={{ padding: 0 }}
            >
              <Link
                to={`/product/${p.id}`}
                onMouseEnter={() => prefetchProduct(p)}
                onFocus={() => prefetchProduct(p)}
                className="aspect-[4/3] relative overflow-hidden bg-ink-800 block w-full"
                aria-label={`Ver detalle de ${p.title}`}
              >
                <ProductImage
                  imageUrl={p.imageUrl}
                  category={p.category}
                  alt={p.title}
                  className={`w-full h-full object-cover transition-transform duration-500 group-hover:scale-110 ${
                    outOfStock ? "grayscale" : ""
                  }`}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-ink-900/90 via-ink-900/30 to-transparent pointer-events-none" />
                {!outOfStock && (
                  <span
                    aria-hidden
                    className="absolute inset-0 grid place-items-center opacity-0 group-hover:opacity-100 transition-opacity bg-ink-900/40"
                  >
                    <span className="px-3 py-1.5 border border-neon-cyan bg-ink-900/80 text-neon-cyan font-display text-xs tracking-widest2 uppercase shadow-glow-soft">
                      ▶ VER FICHA
                    </span>
                  </span>
                )}
                <Chip className="absolute top-3 left-3" tone="cyan">
                  {p.category}
                </Chip>
                {outOfStock && (
                  <div className="absolute inset-0 grid place-items-center bg-ink-900/70">
                    <div className="font-display font-black text-neon-red text-2xl tracking-widest2">
                      SIN STOCK
                    </div>
                  </div>
                )}
                {lowStock && !outOfStock && (
                  <Chip className="absolute top-3 right-3" tone="magenta">
                    LOW · {p.stock}
                  </Chip>
                )}
                <div className="absolute bottom-3 left-3 right-3 font-mono text-[0.6rem] uppercase tracking-widest2 text-fg-muted flex justify-between pointer-events-none">
                  <span>SKU.{p.id.toString().padStart(5, "0")}</span>
                  <span className={p.stock > 0 ? "text-neon-green" : "text-neon-red"}>
                    {p.stock > 0 ? `STK ${p.stock}` : "OFFLINE"}
                  </span>
                </div>
              </Link>

              <div className="p-4 flex flex-col gap-3 flex-1">
                <h3 className="font-display font-semibold text-base line-clamp-2 min-h-[2.5em]">
                  <Link
                    to={`/product/${p.id}`}
                    onMouseEnter={() => prefetchProduct(p)}
                    onFocus={() => prefetchProduct(p)}
                    className="hover:text-neon-cyan transition-colors"
                  >
                    {p.title}
                  </Link>
                </h3>

                {/* Altura reservada aunque el producto no tenga specs: si el bloque
                    desaparece, el precio de esa card sube y queda desalineado con el
                    resto de la fila. overflow-hidden evita que un wrap a dos lineas
                    produzca el mismo problema al reves. */}
                <div className="flex flex-wrap gap-1 -mt-1 h-6 overflow-hidden">
                  {specChips.map((chip) => (
                    <Chip key={`${chip.label}-${chip.value}`} tone="muted">
                      {chip.value}
                    </Chip>
                  ))}
                </div>

                {/* mt-auto sobre el bloque completo: precio y stepper quedan pegados
                    al fondo, asi el titulo de una o dos lineas no los mueve. */}
                <div className="mt-auto flex flex-col gap-3">
                  <div className="flex items-end justify-between">
                    <div>
                      <div className="font-mono text-[0.6rem] uppercase tracking-widest2 text-fg-dim">
                        PRICE
                      </div>
                      <div className="font-display font-bold text-2xl text-neon-cyan text-glow-cyan">
                        {formatPrice(p.price)}
                      </div>
                    </div>
                  </div>

                {/* Mejora 6.2: cantidad desde la grilla, con tope en el stock. */}
                <div className="flex items-stretch gap-2">
                  <div className="flex items-center border border-line shrink-0">
                    <button
                      type="button"
                      onClick={() => stepQuantity(p, -1)}
                      disabled={outOfStock || qty <= 1}
                      className="w-8 h-full hover:bg-neon-cyan/10 hover:text-neon-cyan font-display text-lg leading-none transition-colors disabled:opacity-40"
                      aria-label={`Restar cantidad de ${p.title}`}
                    >
                      −
                    </button>
                    <span
                      className="w-8 text-center font-display font-bold text-neon-cyan"
                      aria-live="polite"
                    >
                      {qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => stepQuantity(p, 1)}
                      disabled={outOfStock || qty >= p.stock}
                      className="w-8 h-full hover:bg-neon-cyan/10 hover:text-neon-cyan font-display text-lg leading-none transition-colors disabled:opacity-40"
                      aria-label={`Sumar cantidad de ${p.title}`}
                    >
                      +
                    </button>
                  </div>
                  <Button
                    variant={outOfStock ? "ghost" : "primary"}
                    disabled={outOfStock}
                    loading={adding}
                    onClick={() => handleAddToCart(p)}
                    className="!flex-1"
                  >
                    {outOfStock ? "AGOTADO" : "+ AÑADIR"}
                  </Button>
                </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <Pagination
        page={page}
        totalPages={productsQuery.data?.totalPages ?? 1}
        disabled={productsQuery.isFetching}
        onPageChange={(next) => applyParams({ page: next })}
        className="pt-6"
      />
    </div>
  );
}
