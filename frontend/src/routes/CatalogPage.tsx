import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { WishlistButton } from "../features/wishlist/WishlistButton";
import { useAddToCart } from "../features/cart/useAddToCart";
import {
  CATALOG_FILTER_TYPES,
  COMPONENT_TYPE_CATEGORY,
  componentTypeShort,
} from "../features/compatibility/componentTypes";
import { getCategories, getProducts } from "../features/products/product.api";
import type { Product } from "../features/products/product.types";
import { formatNumber, formatPrice } from "../lib/format";
import { queryKeys } from "../lib/queryKeys";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import { Field } from "../components/ui/Field";
import { PageHeader } from "../components/ui/PageHeader";
import { Pagination } from "../components/ui/Pagination";
import { ProductImage } from "../components/ui/ProductImage";
import { Spinner } from "../components/ui/Spinner";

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

  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { add, pendingProductId } = useAddToCart({
    onAdded: (_cart, input) => setQuantities((prev) => ({ ...prev, [input.productId]: 1 })),
  });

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
    queryKey: queryKeys.products.list({ page, pageSize: PAGE_SIZE, search: urlSearch, category }),
    queryFn: () =>
      getProducts({ page, pageSize: PAGE_SIZE, search: urlSearch, category }),
    placeholderData: (prev) => prev,
  });

  const categoriesQuery = useQuery({
    queryKey: queryKeys.products.categories(),
    queryFn: getCategories,
    staleTime: 5 * 60 * 1000,
  });

  const items = useMemo(() => productsQuery.data?.items ?? [], [productsQuery.data]);

  /** Mejora 1.1: la lista ya tiene el producto — el detalle abre instantáneo. */
  function prefetchProduct(product: Product) {
    // Solo siembra si no hay dato: no pisa un detalle ya cargado (con spec).
    if (!queryClient.getQueryData(queryKeys.products.detail(product.id))) {
      queryClient.setQueryData(queryKeys.products.detail(product.id), product);
    }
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
    add({ productId: product.id, title: product.title, quantity: quantityFor(product) });
  }

  const hasFilters = !!urlSearch || !!category;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={t("catalog.eyebrow")}
        title={t("catalog.title")}
        subtitle={
          productsQuery.data
            ? t("catalog.subtitle", {
                count: productsQuery.data.totalItems,
                formatted: formatNumber(productsQuery.data.totalItems),
              })
            : t("catalog.subtitleLoading")
        }
      />

      {/* Search bar */}
      <form
        role="search"
        aria-label={t("catalog.searchForm")}
        className="flex flex-wrap gap-3 items-end"
        onSubmit={(e) => {
          e.preventDefault();
          applyParams({ search: commitSearch(searchInput), page: 1 });
        }}
      >
        <Field label={t("catalog.searchLabel")} className="flex-1 min-w-[min(260px,100%)]">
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
                placeholder={t("catalog.search")}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="input !pl-9"
              />
            </div>
          )}
        </Field>
        <Field label={t("catalog.categoryLabel")} className="min-w-[min(200px,100%)]">
          <select
            value={category ?? ""}
            onChange={(e) =>
              applyParams({ category: e.target.value || undefined, page: 1 })
            }
            className="input"
          >
            <option value="">{t("catalog.allCategories")}</option>
            {categoriesQuery.data?.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
        <Button variant="primary" type="submit">
          <span aria-hidden>▶</span> {t("common.search")}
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
            {t("catalog.clearFilters")}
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
      <div className="flex flex-wrap items-center gap-2" role="group" aria-labelledby="catalog-type-label">
        <span
          id="catalog-type-label"
          className="font-mono text-[0.7rem] uppercase tracking-widest2 text-fg-muted mr-1"
        >
          {t("catalog.typeLabel")}
        </span>
        <button
          type="button"
          onClick={() => applyParams({ category: undefined, page: 1 })}
          className={`chip ${category ? "chip-muted" : ""}`}
          aria-pressed={!category}
        >
          {t("catalog.allTypes")}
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
              {componentTypeShort(type)}
            </button>
          );
        })}
      </div>

      {/* Active filter chips */}
      {hasFilters && (
        <div className="flex flex-wrap gap-2">
          {urlSearch && <Chip tone="cyan">{t("catalog.chipSearch", { value: urlSearch })}</Chip>}
          {category && <Chip tone="magenta">{t("catalog.chipCategory", { value: category })}</Chip>}
        </div>
      )}

      {productsQuery.isLoading && (
        <div className="py-16 flex justify-center">
          <Spinner label={t("catalog.loading")} />
        </div>
      )}

      {productsQuery.isError && (
        <EmptyState
          icon="⚠"
          headingLevel={2}
          title={t("catalog.errorTitle")}
          description={t("catalog.errorDescription")}
          action={
            <Button variant="primary" onClick={() => void productsQuery.refetch()}>
              <span aria-hidden>↻</span> {t("common.retry")}
            </Button>
          }
        />
      )}

      {productsQuery.data && items.length === 0 && (
        <EmptyState
          icon="∅"
          headingLevel={2}
          title={t("catalog.emptyTitle")}
          description={t("catalog.empty")}
        />
      )}

      <div
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 stagger"
        aria-busy={productsQuery.isFetching || undefined}
      >
        {items.map((p) => {
          const outOfStock = p.stock === 0;
          const lowStock = p.stock > 0 && p.stock < 5;
          // Mejora 1.9: el spinner afecta SOLO al botón que se tocó.
          const adding = pendingProductId === p.id;
          const qty = quantityFor(p);
          // Specs clave que ya vienen formateadas en el `spec` embebido
          // (socket, tipo de memoria, VRAM…). Las 3 primeras alcanzan.
          const specChips = (p.spec?.chips ?? []).slice(0, 3);
          return (
            <article
              key={p.id}
              className="panel corners group flex flex-col overflow-hidden relative"
              style={{ padding: 0 }}
            >
              <WishlistButton productId={p.id} title={p.title} className="absolute top-3 right-3 z-10" />
              <Link
                to={`/product/${p.id}`}
                onMouseEnter={() => prefetchProduct(p)}
                onFocus={() => prefetchProduct(p)}
                className="aspect-[4/3] relative overflow-hidden bg-ink-800 block w-full"
                // Mismo destino que el link del titulo: fuera del orden de tab y
                // del arbol accesible para no duplicar el enlace.
                tabIndex={-1}
                aria-hidden
              >
                <ProductImage
                  imageUrl={p.imageUrl}
                  category={p.category}
                  alt=""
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
                      ▶ {t("catalog.viewSheet")}
                    </span>
                  </span>
                )}
                <Chip className="absolute top-3 left-3" tone="cyan">
                  {p.category}
                </Chip>
                {outOfStock && (
                  <div className="absolute inset-0 grid place-items-center bg-ink-900/70">
                    <div className="font-display font-black text-neon-red text-2xl tracking-widest2 uppercase">
                      {t("catalog.outOfStock")}
                    </div>
                  </div>
                )}
                {lowStock && !outOfStock && (
                  <Chip className="absolute top-3 right-16" tone="magenta">
                    {t("catalog.lowStock", { count: p.stock })}
                  </Chip>
                )}
                <div className="absolute bottom-3 left-3 right-3 font-mono text-[0.65rem] uppercase tracking-widest2 text-fg flex justify-between pointer-events-none">
                  <span>SKU.{p.id.toString().padStart(5, "0")}</span>
                  <span className={p.stock > 0 ? "text-neon-green" : "text-neon-red"}>
                    {p.stock > 0 ? t("catalog.stockShort", { count: p.stock }) : t("catalog.outOfStock")}
                  </span>
                </div>
              </Link>

              <div className="p-4 flex flex-col gap-3 flex-1">
                <h2 className="font-display font-semibold text-base line-clamp-2 min-h-[2.5em]">
                  <Link
                    to={`/product/${p.id}`}
                    onMouseEnter={() => prefetchProduct(p)}
                    onFocus={() => prefetchProduct(p)}
                    className="hover:text-neon-cyan transition-colors"
                  >
                    {p.title}
                  </Link>
                </h2>
                {/* La imagen (con categoria y stock) es decorativa: el dato va aca. */}
                <p className="sr-only">
                  {p.category} ·{" "}
                  {p.stock > 0 ? t("catalog.stockAria", { count: p.stock }) : t("catalog.outOfStock")}
                </p>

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
                      <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-muted">
                        {t("catalog.price")}
                      </div>
                      <div className="font-display font-bold text-2xl text-neon-cyan text-glow-cyan">
                        {formatPrice(p.price)}
                      </div>
                    </div>
                  </div>

                {/* Mejora 6.2: cantidad desde la grilla, con tope en el stock. */}
                <div className="flex items-stretch gap-2">
                  <div
                    className="flex items-center border border-line shrink-0"
                    role="group"
                    aria-label={t("catalog.quantityGroup", { title: p.title })}
                  >
                    <button
                      type="button"
                      onClick={() => stepQuantity(p, -1)}
                      disabled={outOfStock || qty <= 1}
                      className="w-8 h-full hover:bg-neon-cyan/10 hover:text-neon-cyan font-display text-lg leading-none transition-colors disabled:opacity-40"
                      aria-label={t("catalog.decrease", { title: p.title })}
                    >
                      <span aria-hidden>−</span>
                    </button>
                    <span className="w-8 text-center font-display font-bold text-neon-cyan" aria-live="polite">
                      <span aria-hidden>{qty}</span>
                      <span className="sr-only">{t("cart.quantityValue", { count: qty })}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => stepQuantity(p, 1)}
                      disabled={outOfStock || qty >= p.stock}
                      className="w-8 h-full hover:bg-neon-cyan/10 hover:text-neon-cyan font-display text-lg leading-none transition-colors disabled:opacity-40"
                      aria-label={t("catalog.increase", { title: p.title })}
                    >
                      <span aria-hidden>+</span>
                    </button>
                  </div>
                  <Button
                    variant={outOfStock ? "ghost" : "primary"}
                    disabled={outOfStock}
                    loading={adding}
                    onClick={() => handleAddToCart(p)}
                    className="!flex-1"
                    aria-label={
                      outOfStock
                        ? t("catalog.outOfStockAria", { title: p.title })
                        : t("catalog.addAria", { count: qty, title: p.title })
                    }
                  >
                    {outOfStock ? t("catalog.soldOut") : t("catalog.add")}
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
