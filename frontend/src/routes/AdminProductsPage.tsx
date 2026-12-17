import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  createProduct,
  deleteProduct,
  getCategories,
  getProducts,
  updateProduct,
  type ProductCreateRequest,
} from "../features/products/product.api";
import type { Product } from "../features/products/product.types";
import { fieldError, toApiError } from "../lib/errors";
import type { ApiError } from "../lib/errors";
import { formatNumber, formatPrice } from "../lib/format";
import { productImage } from "../lib/productImage";
import { queryKeys } from "../lib/queryKeys";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { useConfirm } from "../components/ui/confirmContext";
import { EmptyState } from "../components/ui/EmptyState";
import { Field } from "../components/ui/Field";
import { Lightbox } from "../components/ui/Lightbox";
import { Modal } from "../components/ui/Modal";
import { Pagination } from "../components/ui/Pagination";
import { ProductImage } from "../components/ui/ProductImage";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { Spinner } from "../components/ui/Spinner";
import { StatTile } from "../components/ui/StatTile";
import { useToast } from "../components/ui/toastContext";

type StockFilter = "all" | "in" | "low" | "out";

const PAGE_SIZE = 20;
const LOW_STOCK = 5;

export function AdminProductsPage() {
  // El guard de `products.write` vive en <RequirePermission> (router). Aca NO
  // puede haber early-return antes de los hooks: era el bug M3.
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();

  const [editing, setEditing] = useState<Product | null>(null);
  const [creating, setCreating] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput.trim(), 350);
  const [category, setCategory] = useState<string | undefined>(undefined);
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const [zoom, setZoom] = useState<{ src: string; caption: string } | null>(null);

  /**
   * La pagina se guarda junto a los filtros con los que se eligio: al cambiar
   * un filtro la clave deja de coincidir y vuelve sola a 1, sin `useEffect`.
   */
  const filterKey = `${search}|${category ?? ""}`;
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;
  const setPage = (next: number) => setPageState({ key: filterKey, page: next });

  const productsQ = useQuery({
    queryKey: queryKeys.products.admin({ page, pageSize: PAGE_SIZE, search, category }),
    queryFn: () => getProducts({ page, pageSize: PAGE_SIZE, search, category }),
    placeholderData: (prev) => prev,
  });

  const categoriesQ = useQuery({
    queryKey: queryKeys.products.categories(),
    queryFn: getCategories,
    staleTime: 5 * 60 * 1000,
  });

  const delMut = useMutation({
    mutationFn: (product: Product) => deleteProduct(product.id),
    onSuccess: (_data, product) => {
      qc.removeQueries({ queryKey: queryKeys.products.detail(product.id) });
      // Prefijo `products`: lista publica, admin, destacados y categorias.
      void qc.invalidateQueries({ queryKey: queryKeys.products.all() });
      void qc.invalidateQueries({ queryKey: queryKeys.compatibility.all() });
      void qc.invalidateQueries({ queryKey: queryKeys.cart() });
      toast.success(t("adminProducts.toast.deleted", { title: product.title }));
    },
    onError: (err, product) =>
      toast.error(toApiError(err).message, { title: t("adminProducts.toast.deleteFailed", { title: product.title }) }),
  });

  async function askDelete(product: Product) {
    if (delMut.isPending) return;
    const ok = await confirm({
      title: t("adminProducts.delete.title"),
      resource: product.title,
      message: t("adminProducts.delete.message"),
      confirmLabel: t("adminProducts.delete.confirm"),
      variant: "danger",
    });
    if (ok) delMut.mutate(product);
  }

  function clearFilters() {
    setSearchInput("");
    setCategory(undefined);
    setStockFilter("all");
  }

  if (productsQ.isLoading)
    return (
      <div className="py-16 flex justify-center">
        <Spinner label={t("adminProducts.loading")} />
      </div>
    );

  if (!productsQ.data)
    return (
      <EmptyState
        icon="⚠"
        headingLevel={1}
        title={t("adminProducts.errorTitle")}
        description={t("adminProducts.errorDescription")}
        action={
          <Button variant="primary" onClick={() => void productsQ.refetch()}>
            <span aria-hidden>↻</span> {t("common.retry")}
          </Button>
        }
      />
    );

  const data = productsQ.data;

  // Filtro de stock del lado del cliente (busqueda y categoria van al backend).
  const filteredItems = data.items.filter((p) => {
    if (stockFilter === "in") return p.stock > 0;
    if (stockFilter === "low") return p.stock > 0 && p.stock < LOW_STOCK;
    if (stockFilter === "out") return p.stock === 0;
    return true;
  });

  const pageItems = data.items;
  const totalStock = filteredItems.reduce((s, p) => s + p.stock, 0);
  const inStock = pageItems.filter((p) => p.stock > 0).length;
  const outStock = pageItems.filter((p) => p.stock === 0).length;
  const lowStock = pageItems.filter((p) => p.stock > 0 && p.stock < LOW_STOCK).length;

  const stockOptions: { value: StockFilter; label: string }[] = [
    { value: "all", label: t("adminProducts.stock.all", { count: pageItems.length }) },
    { value: "in", label: t("adminProducts.stock.in", { count: inStock }) },
    { value: "low", label: t("adminProducts.stock.low", { count: lowStock }) },
    { value: "out", label: t("adminProducts.stock.out", { count: outStock }) },
  ];

  const closeEditor = () => {
    setCreating(false);
    setEditing(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("adminProducts.eyebrow")}
        title={t("adminProducts.title")}
        subtitle={t("adminProducts.subtitle", { count: data.totalItems })}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            + {t("adminProducts.new")}
          </Button>
        }
      />

      {/* Filtros */}
      <Panel padding="md" className="space-y-4">
        <form role="search" className="flex flex-wrap items-end gap-3" onSubmit={(e) => e.preventDefault()}>
          <Field label={t("common.search")} className="flex-1 min-w-[min(240px,100%)]">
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
                  placeholder={t("adminProducts.searchPlaceholder")}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="input !pl-9"
                  autoComplete="off"
                />
              </div>
            )}
          </Field>
          <Field label={t("adminProducts.fields.category")} className="min-w-[180px]">
            <select value={category ?? ""} onChange={(e) => setCategory(e.target.value || undefined)} className="input">
              <option value="">{t("common.all")}</option>
              {categoriesQ.data?.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          {(search || category || stockFilter !== "all") && (
            <Button variant="ghost" type="button" onClick={clearFilters}>
              {t("common.clear")}
            </Button>
          )}
        </form>

        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="font-mono text-[0.7rem] uppercase tracking-widest2 text-fg-muted mr-1 float-left">
            {t("adminProducts.stock.legend")}
          </legend>
          {stockOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setStockFilter(opt.value)}
              aria-pressed={stockFilter === opt.value}
              className={`min-h-[32px] px-3 py-1 border font-mono text-[0.7rem] uppercase tracking-widest2 transition-all ${
                stockFilter === opt.value
                  ? "border-neon-cyan text-neon-cyan bg-neon-cyan/5 shadow-glow-soft"
                  : "border-line text-fg-muted hover:border-neon-cyan/50"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </fieldset>

        {(search || category) && (
          <div className="flex flex-wrap gap-2">
            {search && <Chip tone="cyan">{t("adminProducts.chipQuery", { value: search })}</Chip>}
            {category && <Chip tone="magenta">{t("adminProducts.chipCategory", { value: category })}</Chip>}
          </div>
        )}
      </Panel>

      {/* Stats: se calculan sobre la pagina actual, no sobre el total. */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile
          label={t("adminProducts.stats.visible")}
          value={formatNumber(filteredItems.length)}
          hint={t("adminProducts.stats.thisPage")}
        />
        <StatTile
          label={t("adminProducts.stats.totalStock")}
          value={formatNumber(totalStock)}
          tone="green"
          hint={t("adminProducts.stats.thisPage")}
        />
        <StatTile label={t("adminProducts.stats.lowStock")} value={formatNumber(lowStock)} tone="magenta" />
        <StatTile label={t("adminProducts.stats.outOfStock")} value={formatNumber(outStock)} tone="red" />
      </div>

      {filteredItems.length === 0 ? (
        <EmptyState
          icon="∅"
          headingLevel={2}
          title={t("adminProducts.emptyTitle")}
          description={t("adminProducts.emptyDescription")}
        />
      ) : (
        <Panel padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-cyber">
              <caption className="sr-only">{t("adminProducts.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="sr-only">{t("adminProducts.colImage")}</span>
                  </th>
                  <th scope="col">{t("adminProducts.fields.title")}</th>
                  <th scope="col">{t("adminProducts.fields.category")}</th>
                  <th scope="col" className="text-right">
                    {t("adminProducts.fields.price")}
                  </th>
                  <th scope="col" className="text-center">
                    {t("adminProducts.fields.stock")}
                  </th>
                  <th scope="col">
                    <span className="sr-only">{t("adminOrders.colActions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((p) => {
                  const img = productImage(p.imageUrl, p.category);
                  const deleting = delMut.isPending && delMut.variables?.id === p.id;
                  return (
                    <tr key={p.id} aria-busy={deleting || undefined}>
                      <td>
                        <button
                          type="button"
                          onClick={() => setZoom({ src: img, caption: p.title })}
                          className="block w-12 h-12 border border-line hover:border-neon-cyan transition-colors cursor-zoom-in overflow-hidden"
                          aria-label={t("adminProducts.zoomAria", { title: p.title })}
                        >
                          <ProductImage imageUrl={p.imageUrl} category={p.category} alt="" className="w-full h-full object-cover" />
                        </button>
                      </td>
                      <th scope="row" className="!font-normal text-left">
                        <div className="font-display font-semibold">{p.title}</div>
                        <div className="font-mono text-xs text-fg-muted">SKU.{p.id.toString().padStart(5, "0")}</div>
                      </th>
                      <td>
                        <Chip tone="cyan">{p.category}</Chip>
                      </td>
                      <td className="text-right font-display font-bold text-neon-cyan">{formatPrice(p.price)}</td>
                      <td className="text-center">
                        <span
                          className={`font-mono ${
                            p.stock === 0 ? "text-neon-red" : p.stock < LOW_STOCK ? "text-neon-magenta" : "text-neon-green"
                          }`}
                        >
                          {p.stock}
                        </span>
                        {p.stock === 0 && <span className="sr-only"> · {t("adminProducts.stats.outOfStock")}</span>}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setEditing(p)}
                          disabled={deleting}
                          aria-label={t("adminProducts.editAria", { title: p.title })}
                          className="min-h-[24px] py-1 font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-cyan hover:text-glow-cyan mr-3 disabled:opacity-40"
                        >
                          [{t("common.edit")}]
                        </button>
                        <button
                          type="button"
                          disabled={delMut.isPending}
                          aria-busy={deleting || undefined}
                          onClick={() => void askDelete(p)}
                          aria-label={t("adminProducts.deleteAria", { title: p.title })}
                          className="min-h-[24px] py-1 font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-red hover:text-glow-magenta disabled:opacity-40"
                        >
                          [{deleting ? "…" : t("common.delete")}]
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <Pagination page={page} totalPages={data.totalPages} disabled={productsQ.isFetching} onPageChange={setPage} />

      {(creating || editing) && (
        <ProductEditor
          product={editing}
          onClose={closeEditor}
          onSaved={(title, wasEdit) => {
            closeEditor();
            void qc.invalidateQueries({ queryKey: queryKeys.products.all() });
            void qc.invalidateQueries({ queryKey: queryKeys.compatibility.all() });
            if (wasEdit) void qc.invalidateQueries({ queryKey: queryKeys.cart() });
            toast.success(t(wasEdit ? "adminProducts.toast.updated" : "adminProducts.toast.created", { title }));
          }}
        />
      )}

      <Lightbox
        open={!!zoom}
        src={zoom?.src ?? null}
        caption={zoom?.caption}
        alt={zoom?.caption}
        onClose={() => setZoom(null)}
      />
    </div>
  );
}

function ProductEditor({
  product,
  onClose,
  onSaved,
}: {
  product: Product | null;
  onClose: () => void;
  onSaved: (title: string, wasEdit: boolean) => void;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const isEdit = !!product;
  const [form, setForm] = useState<ProductCreateRequest>({
    title: product?.title ?? "",
    category: product?.category ?? "",
    price: product?.price ?? 0,
    stock: product?.stock ?? 0,
    imageUrl: product?.imageUrl ?? "",
  });
  const [localError, setLocalError] = useState<string | null>(null);

  /** `Number("")` da 0 en silencio: mantenemos el campo vacio como 0 explicito. */
  const numeric = (raw: string) => (raw.trim() === "" ? 0 : Number(raw));

  const saveMut = useMutation({
    mutationFn: async () => {
      const title = form.title.trim();
      const category = form.category.trim();
      const imageUrl = form.imageUrl?.trim() || null;
      if (product) await updateProduct(product.id, { title, category, price: form.price, imageUrl });
      else await createProduct({ ...form, title, category, imageUrl });
      return title;
    },
    onSuccess: (title) => onSaved(title, isEdit),
  });

  const serverError: ApiError | null = saveMut.error ? toApiError(saveMut.error) : null;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (saveMut.isPending) return;
    setLocalError(null);
    saveMut.reset();
    if (!form.title.trim()) return setLocalError(t("adminProducts.validation.title"));
    if (!form.category.trim()) return setLocalError(t("adminProducts.validation.category"));
    if (!Number.isFinite(form.price) || form.price < 0) return setLocalError(t("adminProducts.validation.price"));
    if (!Number.isFinite(form.stock) || form.stock < 0) return setLocalError(t("adminProducts.validation.stock"));
    saveMut.mutate();
  }

  return (
    <Modal
      open
      title={isEdit ? t("adminProducts.editTitle") : t("adminProducts.createTitle")}
      onClose={onClose}
      error={localError ?? saveMut.error ?? undefined}
      onDismissError={() => {
        setLocalError(null);
        saveMut.reset();
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saveMut.isPending}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form={formId} loading={saveMut.isPending}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label={t("adminProducts.fields.title")} required error={fieldError(serverError, "title")}>
          <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="input" required />
        </Field>
        <Field label={t("adminProducts.fields.category")} required error={fieldError(serverError, "category")}>
          <input
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            className="input"
            required
          />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={t("adminProducts.fields.priceUsd")} required error={fieldError(serverError, "price")}>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={form.price}
              onChange={(e) => setForm({ ...form, price: numeric(e.target.value) })}
              className="input"
              required
            />
          </Field>
          <Field
            label={t("adminProducts.fields.stock")}
            hint={isEdit ? t("adminProducts.stockReadonly") : undefined}
            error={fieldError(serverError, "stock")}
          >
            <input
              type="number"
              inputMode="numeric"
              min="0"
              value={form.stock}
              disabled={isEdit}
              onChange={(e) => setForm({ ...form, stock: numeric(e.target.value) })}
              className="input disabled:opacity-50"
            />
          </Field>
        </div>
        <Field
          label={t("adminProducts.fields.imageUrl")}
          hint={t("adminProducts.imageHint")}
          error={fieldError(serverError, "imageUrl")}
        >
          <input
            type="url"
            inputMode="url"
            value={form.imageUrl ?? ""}
            onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
            className="input font-mono text-xs"
            placeholder="https://"
          />
        </Field>
        <div className="border border-line p-2 inline-block">
          <ProductImage imageUrl={form.imageUrl} category={form.category} alt="" className="w-32 h-32 object-cover" />
        </div>
      </form>
    </Modal>
  );
}
