import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { addItem } from "../features/cart/cart.api";
import {
  ProductCompatibilitySection,
  ProductSpecsSection,
} from "../features/products/ProductSpecsSection";
import { getProduct } from "../features/products/product.api";
import { useAuthStore } from "../features/auth/auth.store";
import { toErrorMessage } from "../lib/errors";
import { formatPrice } from "../lib/format";
import { productImage } from "../lib/productImage";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import { Lightbox } from "../components/ui/Lightbox";
import { Panel } from "../components/ui/Panel";
import { ProductImage } from "../components/ui/ProductImage";
import { Spinner } from "../components/ui/Spinner";
import { useToast } from "../components/ui/toastContext";

/**
 * Detalle de producto (mejora 1.1).
 *
 * `GET /api/products/{id}` ya existía y no lo usaba nadie: el catálogo solo
 * abría un lightbox. Acá va la ficha completa — imagen grande, categoría,
 * stock, selector de cantidad y compra directa — más "Especificaciones"
 * (el `spec` que viene embebido en el producto) y "Compatibilidad" (candidatos
 * traídos del motor; ver docs/compatibilidad-pc.md).
 */
export function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const productId = Number(id);

  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  const [quantity, setQuantity] = useState(1);
  const [zoom, setZoom] = useState(false);

  const productQ = useQuery({
    queryKey: ["product", productId],
    queryFn: () => getProduct(productId),
    enabled: Number.isFinite(productId) && productId > 0,
  });

  const addMut = useMutation({
    mutationFn: (qty: number) => addItem(productId, qty),
    onSuccess: (cart, qty) => {
      queryClient.setQueryData(["cart"], cart);
      toast.success(
        qty === 1 ? "Loot agregado al inventario" : `${qty} unidades agregadas`,
        { title: "CARRITO" }
      );
    },
    onError: (err) => toast.error(toErrorMessage(err), { title: "CARRITO" }),
  });

  if (productQ.isLoading) {
    return (
      <div className="py-16 flex justify-center">
        <Spinner label="cargando_ficha" />
      </div>
    );
  }

  if (productQ.isError || !productQ.data) {
    return (
      <EmptyState
        icon="⊘"
        title="Producto no encontrado"
        description="El item no existe o fue dado de baja del catálogo."
        action={
          <Link to="/" className="btn btn-primary">
            ▶ Volver al catálogo
          </Link>
        }
      />
    );
  }

  const product = productQ.data;
  const outOfStock = product.stock === 0;
  const lowStock = product.stock > 0 && product.stock < 5;
  const maxQty = Math.max(1, product.stock);
  const qty = Math.min(Math.max(1, quantity), maxQty);

  function handleAdd() {
    if (!user) {
      navigate(`/login?return=${encodeURIComponent(`/product/${productId}`)}`);
      return;
    }
    if (!hasPermission("cart.use")) {
      toast.error("Tu rol no puede comprar", { title: "CARRITO" });
      return;
    }
    addMut.mutate(qty);
  }

  return (
    <div className="space-y-6">
      <nav
        aria-label="Migas de pan"
        className="font-mono text-[0.7rem] uppercase tracking-widest2 text-fg-muted flex flex-wrap items-center gap-2"
      >
        <Link to="/" className="hover:text-neon-cyan">
          catálogo
        </Link>
        <span aria-hidden>/</span>
        <Link
          to={`/?category=${encodeURIComponent(product.category)}`}
          className="hover:text-neon-cyan"
        >
          {product.category}
        </Link>
        <span aria-hidden>/</span>
        <span className="text-neon-cyan">SKU.{product.id.toString().padStart(5, "0")}</span>
      </nav>

      <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-6 items-start">
        {/* Imagen grande */}
        <Panel corners padding="none" className="overflow-hidden">
          <button
            type="button"
            onClick={() => setZoom(true)}
            className="block w-full aspect-[4/3] relative bg-ink-800 cursor-zoom-in group"
            aria-label={`Ampliar imagen de ${product.title}`}
          >
            <ProductImage
              imageUrl={product.imageUrl}
              category={product.category}
              alt={product.title}
              loading="eager"
              className={`w-full h-full object-cover transition-transform duration-500 group-hover:scale-105 ${
                outOfStock ? "grayscale" : ""
              }`}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-ink-900/70 via-transparent to-transparent pointer-events-none" />
            <Chip className="absolute top-3 left-3" tone="cyan">
              {product.category}
            </Chip>
            <span
              aria-hidden
              className="absolute bottom-3 right-3 px-2 py-1 border border-line bg-ink-900/80 font-mono text-[0.6rem] uppercase tracking-widest2 text-fg-muted"
            >
              ⤢ zoom
            </span>
          </button>
        </Panel>

        {/* Ficha de compra */}
        <Panel corners glow padding="lg" className="space-y-5">
          <div>
            <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan">
              // FICHA_DE_PRODUCTO
            </div>
            <h1 className="font-display font-black uppercase text-3xl md:text-4xl leading-tight mt-1">
              {product.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {outOfStock ? (
              <Chip tone="red">SIN STOCK</Chip>
            ) : lowStock ? (
              <Chip tone="magenta">ÚLTIMAS {product.stock} UNIDADES</Chip>
            ) : (
              <Chip tone="green">EN STOCK · {product.stock}</Chip>
            )}
            {!product.isActive && <Chip tone="red">FUERA DE CATÁLOGO</Chip>}
          </div>

          <div>
            <div className="font-mono text-[0.6rem] uppercase tracking-widest2 text-fg-dim">
              PRECIO
            </div>
            <div className="font-display font-black text-4xl text-neon-cyan text-glow-cyan">
              {formatPrice(product.price)}
            </div>
          </div>

          <div className="divider-neon" />

          <div className="flex flex-wrap items-stretch gap-3">
            <div className="flex items-center border border-line">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                disabled={outOfStock || qty <= 1}
                className="w-10 h-10 hover:bg-neon-cyan/10 hover:text-neon-cyan font-display text-xl leading-none transition-colors disabled:opacity-40"
                aria-label="Restar una unidad"
              >
                −
              </button>
              <span
                className="w-12 text-center font-display font-bold text-lg text-neon-cyan"
                aria-live="polite"
              >
                {qty}
              </span>
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                disabled={outOfStock || qty >= product.stock}
                className="w-10 h-10 hover:bg-neon-cyan/10 hover:text-neon-cyan font-display text-xl leading-none transition-colors disabled:opacity-40"
                aria-label="Sumar una unidad"
              >
                +
              </button>
            </div>
            <Button
              variant={outOfStock ? "ghost" : "magenta"}
              disabled={outOfStock}
              loading={addMut.isPending}
              onClick={handleAdd}
              className="!flex-1 !py-3"
            >
              {outOfStock ? "AGOTADO" : "▶ AGREGAR AL CARRITO"}
            </Button>
          </div>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 font-mono text-xs border-t border-line pt-4">
            <div className="flex justify-between">
              <dt className="text-fg-muted uppercase tracking-widest2">SKU</dt>
              <dd>{product.id.toString().padStart(5, "0")}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-fg-muted uppercase tracking-widest2">Categoría</dt>
              <dd className="text-neon-cyan">{product.category}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-fg-muted uppercase tracking-widest2">Stock</dt>
              <dd className={outOfStock ? "text-neon-red" : "text-neon-green"}>
                {product.stock}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-fg-muted uppercase tracking-widest2">Envío</dt>
              <dd className="text-neon-green">24/48 h</dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-3">
            <Link to="/" className="btn btn-ghost btn-sm">
              ← Seguir explorando
            </Link>
            {user && hasPermission("cart.use") && (
              <Link to="/cart" className="btn btn-ghost btn-sm">
                Ir al carrito →
              </Link>
            )}
          </div>
        </Panel>
      </div>

      {/*
        Ficha técnica + compatibilidad. Ambas se autoocultan cuando el producto
        no es un componente de PC (`spec === null`) o cuando su tipo no
        participa de las reglas (monitores, periféricos).
      */}
      <ProductSpecsSection spec={product.spec} />
      <ProductCompatibilitySection productId={product.id} spec={product.spec} />

      <Lightbox
        open={zoom}
        src={zoom ? productImage(product.imageUrl, product.category) : null}
        caption={product.title}
        alt={product.title}
        onClose={() => setZoom(false)}
      />
    </div>
  );
}
