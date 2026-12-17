import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { useAddToCart } from "../features/cart/useAddToCart";
import { BoughtTogetherSection } from "../features/products/BoughtTogetherSection";
import { WishlistButton } from "../features/wishlist/WishlistButton";
import { ProductCompatibilitySection, ProductSpecsSection } from "../features/products/ProductSpecsSection";
import { getProduct } from "../features/products/product.api";
import { useAuthStore } from "../features/auth/auth.store";
import { useDocumentTitle } from "../lib/documentTitle";
import { formatPrice } from "../lib/format";
import { productImage } from "../lib/productImage";
import { queryKeys } from "../lib/queryKeys";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import { Lightbox } from "../components/ui/Lightbox";
import { Panel } from "../components/ui/Panel";
import { ProductImage } from "../components/ui/ProductImage";
import { Spinner } from "../components/ui/Spinner";

/**
 * Detalle de producto (mejora 1.1): imagen grande, categoria, stock, selector
 * de cantidad y compra directa, mas "Especificaciones" (el `spec` embebido) y
 * "Compatibilidad" (candidatos del motor; ver docs/compatibilidad-pc.md).
 */
export function ProductDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const productId = Number(id);

  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const { add, isPending } = useAddToCart();

  const [quantity, setQuantity] = useState(1);
  const [zoom, setZoom] = useState(false);

  const productQ = useQuery({
    queryKey: queryKeys.products.detail(productId),
    queryFn: () => getProduct(productId),
    enabled: Number.isFinite(productId) && productId > 0,
  });

  // El <title> lleva el nombre del producto en vez del generico "Producto".
  useDocumentTitle(productQ.data?.title ?? null);

  if (productQ.isLoading) {
    return (
      <div className="py-16 flex justify-center">
        <Spinner label={t("product.loading")} />
      </div>
    );
  }

  if (productQ.isError || !productQ.data) {
    return (
      <EmptyState
        icon="⊘"
        headingLevel={1}
        title={t("product.notFoundTitle")}
        description={t("product.notFoundDescription")}
        action={
          <Link to="/" className="btn btn-primary">
            <span aria-hidden>▶</span> {t("guard.backToCatalog")}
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
  const sku = product.id.toString().padStart(5, "0");

  return (
    <div className="space-y-6">
      <nav
        aria-label={t("product.breadcrumb")}
        className="font-mono text-[0.7rem] uppercase tracking-widest2 text-fg-muted"
      >
        <ol className="flex flex-wrap items-center gap-2">
          <li>
            <Link to="/" className="inline-block py-1 hover:text-neon-cyan">
              {t("nav.catalog")}
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li>
            <Link
              to={`/?category=${encodeURIComponent(product.category)}`}
              className="inline-block py-1 hover:text-neon-cyan"
            >
              {product.category}
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li aria-current="page" className="text-neon-cyan">
            SKU.{sku}
          </li>
        </ol>
      </nav>

      <div className="grid lg:grid-cols-[1.05fr_0.95fr] gap-6 items-start">
        {/* Imagen grande */}
        <Panel corners padding="none" className="overflow-hidden relative">
          {/* La categoria y la pista "Ampliar" van FUERA del boton: con texto visible adentro,
              el nombre accesible ("Ampliar imagen de ...") no lo contenia (axe label-content-name-mismatch). */}
          <button
            type="button"
            onClick={() => setZoom(true)}
            className="block w-full aspect-[4/3] relative bg-ink-800 cursor-zoom-in group"
            aria-label={t("product.zoom", { title: product.title })}
          >
            <ProductImage
              imageUrl={product.imageUrl}
              category={product.category}
              alt=""
              loading="eager"
              className={`w-full h-full object-cover transition-transform duration-500 group-hover:scale-105 ${
                outOfStock ? "grayscale" : ""
              }`}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-ink-900/70 via-transparent to-transparent pointer-events-none" />
          </button>
          <Chip className="absolute top-3 left-3 pointer-events-none" tone="cyan" aria-hidden>
            {product.category}
          </Chip>
          <span
            aria-hidden
            className="absolute bottom-3 right-3 px-2 py-1 border border-line bg-ink-900/80 font-mono text-[0.65rem] uppercase tracking-widest2 text-fg pointer-events-none"
          >
            ⤢ {t("product.zoomHint")}
          </span>
        </Panel>

        {/* Ficha de compra */}
        <Panel corners glow padding="lg" className="space-y-5">
          <div>
            <div aria-hidden className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan">
              {t("product.eyebrow")}
            </div>
            <h1 className="font-display font-black uppercase text-3xl md:text-4xl leading-tight mt-1 break-words">
              {product.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {outOfStock ? (
              <Chip tone="red">{t("catalog.outOfStock")}</Chip>
            ) : lowStock ? (
              <Chip tone="magenta">{t("product.lastUnits", { count: product.stock })}</Chip>
            ) : (
              <Chip tone="green">{t("product.inStock", { count: product.stock })}</Chip>
            )}
            {!product.isActive && <Chip tone="red">{t("product.inactive")}</Chip>}
          </div>

          <div>
            <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-muted">
              {t("catalog.price")}
            </div>
            <div className="font-display font-black text-4xl text-neon-cyan text-glow-cyan">
              {formatPrice(product.price)}
            </div>
          </div>

          <div className="divider-neon" />

          <div className="flex flex-wrap items-stretch gap-3">
            <div
              className="flex items-center border border-line"
              role="group"
              aria-label={t("catalog.quantityGroup", { title: product.title })}
            >
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                disabled={outOfStock || qty <= 1}
                className="w-10 h-10 hover:bg-neon-cyan/10 hover:text-neon-cyan font-display text-xl leading-none transition-colors disabled:opacity-40"
                aria-label={t("catalog.decrease", { title: product.title })}
              >
                <span aria-hidden>−</span>
              </button>
              <span className="w-12 text-center font-display font-bold text-lg text-neon-cyan" aria-live="polite">
                <span aria-hidden>{qty}</span>
                <span className="sr-only">{t("cart.quantityValue", { count: qty })}</span>
              </span>
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                disabled={outOfStock || qty >= product.stock}
                className="w-10 h-10 hover:bg-neon-cyan/10 hover:text-neon-cyan font-display text-xl leading-none transition-colors disabled:opacity-40"
                aria-label={t("catalog.increase", { title: product.title })}
              >
                <span aria-hidden>+</span>
              </button>
            </div>
            <Button
              variant={outOfStock ? "ghost" : "magenta"}
              disabled={outOfStock}
              loading={isPending}
              onClick={() => add({ productId: product.id, title: product.title, quantity: qty })}
              className="!flex-1 !py-3"
            >
              {outOfStock ? (
                t("catalog.soldOut")
              ) : (
                <>
                  <span aria-hidden>▶</span> {t("cart.addToCart")}
                </>
              )}
            </Button>
          </div>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 font-mono text-xs border-t border-line pt-4">
            <div className="flex justify-between gap-2">
              <dt className="text-fg-muted uppercase tracking-widest2">{t("product.sku")}</dt>
              <dd>{sku}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-fg-muted uppercase tracking-widest2">{t("catalog.categoryLabel")}</dt>
              <dd className="text-neon-cyan text-right">{product.category}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-fg-muted uppercase tracking-widest2">{t("product.stock")}</dt>
              <dd className={outOfStock ? "text-neon-red" : "text-neon-green"}>{product.stock}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-fg-muted uppercase tracking-widest2">{t("cart.rowShipping")}</dt>
              <dd className="text-neon-green">{t("product.shippingTime")}</dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-3">
            <WishlistButton productId={product.id} title={product.title} variant="inline" className="btn-sm" />
            <Link to="/" className="btn btn-ghost btn-sm">
              <span aria-hidden>←</span> {t("cart.keepBrowsing")}
            </Link>
            {user && hasPermission("cart.use") && (
              <Link to="/cart" className="btn btn-ghost btn-sm">
                {t("product.goToCart")} <span aria-hidden>→</span>
              </Link>
            )}
          </div>
        </Panel>
      </div>

      {/*
        Ficha tecnica + compatibilidad. Ambas se autoocultan cuando el producto
        no es un componente de PC (`spec === null`) o cuando su tipo no
        participa de las reglas (monitores, perifericos).
      */}
      <ProductSpecsSection spec={product.spec} />
      <ProductCompatibilitySection productId={product.id} spec={product.spec} />
      <BoughtTogetherSection productId={product.id} />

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
