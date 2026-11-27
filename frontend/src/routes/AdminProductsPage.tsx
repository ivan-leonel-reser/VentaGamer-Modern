import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  createProduct,
  deleteProduct,
  getCategories,
  getProducts,
  updateProduct,
  type ProductCreateRequest,
} from "../features/products/product.api";
import type { Product } from "../features/products/product.types";
import { toApiError, toErrorMessage } from "../lib/errors";
import { formatPrice } from "../lib/format";
import { productImage } from "../lib/productImage";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { useConfirm } from "../components/ui/confirmContext";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorBanner } from "../components/ui/ErrorBanner";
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

export function AdminProductsPage() {
  // El guard de `products.write` vive en <RequirePermission> (App.tsx). Acá NO
  // puede haber early-return antes de los hooks: era el bug M3.
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();

  const [editing, setEditing] = useState<Product | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput.trim(), 350);
  const [category, setCategory] = useState<string | undefined>(undefined);
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const [zoom, setZoom] = useState<{ src: string; caption: string } | null>(null);

  /**
   * La página se guarda junto a los filtros con los que se eligió: al cambiar
   * un filtro la clave deja de coincidir y vuelve sola a 1, sin `useEffect` +
   * `setPage` (que dispara un render en cascada). Mismo patrón que el menú
   * mobile del Layout.
   */
  const filterKey = `${search}|${category ?? ""}`;
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;
  const setPage = (next: number) => setPageState({ key: filterKey, page: next });

  const productsQ = useQuery({
    queryKey: ["admin-products", { page, search, category }],
    queryFn: () => getProducts({ page, pageSize: PAGE_SIZE, search, category }),
    placeholderData: (prev) => prev,
  });

  const categoriesQ = useQuery({
    queryKey: ["categories"],
    queryFn: getCategories,
    staleTime: 5 * 60 * 1000,
  });

  const delMut = useMutation({
    mutationFn: deleteProduct,
    onSuccess: (_data, productId) => {
      qc.invalidateQueries({ queryKey: ["admin-products"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.removeQueries({ queryKey: ["product", productId] });
      toast.success("Producto eliminado del catálogo");
    },
    onError: (err) => setError(toErrorMessage(err)),
  });

  async function askDelete(product: Product) {
    const ok = await confirm({
      title: "Eliminar producto",
      resource: product.title,
      message:
        "Se da de baja del catálogo. Los carritos que lo tengan van a marcarlo como no disponible.",
      confirmLabel: "▶ Eliminar producto",
      variant: "danger",
    });
    if (ok) delMut.mutate(product.id);
  }

  function clearFilters() {
    setSearchInput("");
    setCategory(undefined);
    setStockFilter("all");
  }

  if (productsQ.isLoading)
    return (
      <div className="py-16 flex justify-center">
        <Spinner label="cargando_productos" />
      </div>
    );

  if (!productsQ.data)
    return (
      <EmptyState
        icon="⚠"
        title="Error al cargar"
        description="No pudimos traer el catálogo."
        action={
          <Button variant="primary" onClick={() => productsQ.refetch()}>
            ↻ Reintentar
          </Button>
        }
      />
    );

  const data = productsQ.data;

  // filtro client-side por stock (search/category van al backend)
  const filteredItems = data.items.filter((p) => {
    if (stockFilter === "in") return p.stock > 0;
    if (stockFilter === "low") return p.stock > 0 && p.stock < 5;
    if (stockFilter === "out") return p.stock === 0;
    return true;
  });

  const totalStock = filteredItems.reduce((s, p) => s + p.stock, 0);
  const inStock = filteredItems.filter((p) => p.stock > 0).length;
  const outStock = filteredItems.filter((p) => p.stock === 0).length;
  const lowStock = filteredItems.filter((p) => p.stock > 0 && p.stock < 5).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="// GESTION_PRODUCTOS"
        title="Catálogo · Admin"
        subtitle={`${data.totalItems} productos en el sistema`}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            + Nuevo producto
          </Button>
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {/* Filtros */}
      <Panel padding="md" className="space-y-4">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => e.preventDefault()}
        >
          <Field label="Buscar" className="flex-1 min-w-[240px]">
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
                  placeholder="Título / SKU..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="input !pl-9"
                />
              </div>
            )}
          </Field>
          <Field label="Categoría" className="min-w-[180px]">
            <select
              value={category ?? ""}
              onChange={(e) => setCategory(e.target.value || undefined)}
              className="input"
            >
              <option value="">Todas</option>
              {categoriesQ.data?.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          {(search || category || stockFilter !== "all") && (
            <Button variant="ghost" type="button" onClick={clearFilters}>
              Limpiar
            </Button>
          )}
        </form>

        {/* Stock filter pills */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-muted">
            STOCK ::
          </span>
          {(
            [
              { v: "all", l: `Todos · ${data.totalItems}` },
              { v: "in", l: `En stock · ${inStock}` },
              { v: "low", l: `Bajo · ${lowStock}` },
              { v: "out", l: `Agotado · ${outStock}` },
            ] as { v: StockFilter; l: string }[]
          ).map((opt) => (
            <button
              key={opt.v}
              type="button"
              onClick={() => setStockFilter(opt.v)}
              aria-pressed={stockFilter === opt.v}
              className={`px-3 py-1 border font-mono text-[0.65rem] uppercase tracking-widest2 transition-all ${
                stockFilter === opt.v
                  ? "border-neon-cyan text-neon-cyan bg-neon-cyan/5 shadow-glow-soft"
                  : "border-line text-fg-muted hover:border-neon-cyan/50"
              }`}
            >
              {opt.l}
            </button>
          ))}
        </div>

        {(search || category) && (
          <div className="flex flex-wrap gap-2">
            {search && <Chip tone="cyan">QUERY · {search}</Chip>}
            {category && <Chip tone="magenta">CAT · {category}</Chip>}
          </div>
        )}
      </Panel>

      {/* Stats — ojo: se calculan sobre la página actual, no sobre el total. */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile label="Visibles" value={filteredItems.length} hint="en esta página" />
        <StatTile
          label="Stock total"
          value={totalStock}
          tone="green"
          hint="en esta página"
        />
        <StatTile label="Stock bajo" value={lowStock} tone="magenta" />
        <StatTile label="Sin stock" value={outStock} tone="red" />
      </div>

      {filteredItems.length === 0 ? (
        <EmptyState
          icon="∅"
          title="Sin resultados"
          description="No hay productos con esos filtros. Probá relajar la búsqueda."
        />
      ) : (
        <Panel padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-cyber">
              <thead>
                <tr>
                  <th></th>
                  <th>Producto</th>
                  <th>Categoría</th>
                  <th className="text-right">Precio</th>
                  <th className="text-center">Stock</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((p) => {
                  const img = productImage(p.imageUrl, p.category);
                  const deleting = delMut.isPending && delMut.variables === p.id;
                  return (
                    <tr key={p.id}>
                      <td>
                        <button
                          type="button"
                          onClick={() => setZoom({ src: img, caption: p.title })}
                          className="block w-12 h-12 border border-line hover:border-neon-cyan transition-colors cursor-zoom-in overflow-hidden"
                          aria-label={`Ver ${p.title}`}
                        >
                          <ProductImage
                            imageUrl={p.imageUrl}
                            category={p.category}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        </button>
                      </td>
                      <td>
                        <div className="font-display font-semibold">{p.title}</div>
                        <div className="font-mono text-xs text-fg-dim">
                          SKU.{p.id.toString().padStart(5, "0")}
                        </div>
                      </td>
                      <td>
                        <Chip tone="cyan">{p.category}</Chip>
                      </td>
                      <td className="text-right font-display font-bold text-neon-cyan">
                        {formatPrice(p.price)}
                      </td>
                      <td className="text-center">
                        <span
                          className={`font-mono ${
                            p.stock === 0
                              ? "text-neon-red"
                              : p.stock < 5
                              ? "text-neon-magenta"
                              : "text-neon-green"
                          }`}
                        >
                          {p.stock}
                        </span>
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setEditing(p)}
                          className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan hover:text-glow-cyan mr-3"
                        >
                          [editar]
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => askDelete(p)}
                          className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-red hover:text-glow-magenta disabled:opacity-40"
                        >
                          [{deleting ? "..." : "eliminar"}]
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

      <Pagination
        page={page}
        totalPages={data.totalPages}
        disabled={productsQ.isFetching}
        onPageChange={setPage}
      />

      {(creating || editing) && (
        <ProductEditor
          product={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={(title, wasEdit) => {
            setCreating(false);
            setEditing(null);
            qc.invalidateQueries({ queryKey: ["admin-products"] });
            qc.invalidateQueries({ queryKey: ["products"] });
            qc.invalidateQueries({ queryKey: ["product"] });
            qc.invalidateQueries({ queryKey: ["categories"] });
            toast.success(`Producto "${title}" ${wasEdit ? "actualizado" : "creado"}`);
          }}
          onError={setError}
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
  onError,
}: {
  product: Product | null;
  onClose: () => void;
  onSaved: (title: string, wasEdit: boolean) => void;
  onError: (e: string) => void;
}) {
  const isEdit = !!product;
  const [form, setForm] = useState<ProductCreateRequest>({
    title: product?.title ?? "",
    category: product?.category ?? "",
    price: product?.price ?? 0,
    stock: product?.stock ?? 0,
    imageUrl: product?.imageUrl ?? "",
  });
  const [saving, setSaving] = useState(false);

  /** `Number("")` da 0 en silencio: mantenemos el campo vacío como 0 explícito. */
  const numeric = (raw: string) => (raw.trim() === "" ? 0 : Number(raw));

  async function save() {
    if (!form.title.trim()) return onError("Título requerido");
    if (!form.category.trim()) return onError("Categoría requerida");
    if (!Number.isFinite(form.price) || form.price < 0)
      return onError("Precio no puede ser negativo");
    if (!Number.isFinite(form.stock) || form.stock < 0)
      return onError("Stock no puede ser negativo");

    setSaving(true);
    try {
      if (product) {
        await updateProduct(product.id, {
          title: form.title.trim(),
          category: form.category.trim(),
          price: form.price,
          imageUrl: form.imageUrl?.trim() || null,
        });
        onSaved(form.title.trim(), true);
      } else {
        await createProduct({
          ...form,
          title: form.title.trim(),
          category: form.category.trim(),
          imageUrl: form.imageUrl?.trim() || null,
        });
        onSaved(form.title.trim(), false);
      }
    } catch (e) {
      onError(toApiError(e).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      title={isEdit ? "EDITAR PRODUCTO" : "NUEVO PRODUCTO"}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={save} loading={saving}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Título" required>
          <input
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="input"
          />
        </Field>
        <Field label="Categoría" required>
          <input
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            className="input"
            placeholder="Procesadores, Motherboards, Consolas..."
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Precio (USD)" required>
            <input
              type="number"
              step="0.01"
              min="0"
              value={form.price}
              onChange={(e) => setForm({ ...form, price: numeric(e.target.value) })}
              className="input"
            />
          </Field>
          <Field label="Stock" hint={isEdit ? "no editable acá" : undefined}>
            <input
              type="number"
              min="0"
              value={form.stock}
              disabled={isEdit}
              onChange={(e) => setForm({ ...form, stock: numeric(e.target.value) })}
              className="input disabled:opacity-50"
            />
          </Field>
        </div>
        <Field label="URL de imagen" hint="opcional · si se omite, fallback por categoría">
          <input
            value={form.imageUrl ?? ""}
            onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
            className="input font-mono text-xs"
            placeholder="https://..."
          />
        </Field>
        <div className="border border-line p-2 inline-block">
          <ProductImage
            imageUrl={form.imageUrl}
            category={form.category}
            alt=""
            className="w-32 h-32 object-cover"
          />
        </div>
      </div>
    </Modal>
  );
}
