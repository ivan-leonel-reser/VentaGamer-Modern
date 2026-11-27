import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { ProductImage } from "../components/ui/ProductImage";
import { Spinner } from "../components/ui/Spinner";
import { useAddToCart } from "../features/cart/useAddToCart";
import { useAuthStore } from "../features/auth/auth.store";
import { parseTargetPrice, reachedTarget } from "../features/wishlist/wishlist.api";
import type { WishlistItem } from "../features/wishlist/wishlist.api";
import { useToggleWishlist, useUpdateWatch, useWishlistQuery } from "../features/wishlist/useWishlist";
import { formatDate, formatPrice } from "../lib/format";

/**
 * `/wishlist` — lista de deseos. Cada producto dice qué vigila el "agente
 * vigía" del backend (baja de precio, vuelta de stock, precio objetivo); los
 * avisos llegan por la campanita (kinds `wishlist.price` / `wishlist.stock`).
 */
export function WishlistPage() {
  const { t } = useTranslation();
  const q = useWishlistQuery();
  const items = q.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("wishlist.eyebrow")}
        title={t("wishlist.title")}
        subtitle={items.length > 0 ? t("wishlist.subtitle", { count: items.length }) : t("wishlist.subtitleEmpty")}
        accent="magenta"
      />

      <Panel padding="md" className="flex flex-col sm:flex-row gap-3 sm:items-center border-neon-magenta/40">
        <span aria-hidden className="text-2xl text-neon-magenta">
          ◉
        </span>
        <div className="text-sm">
          <h2 className="font-display font-semibold text-neon-magenta">{t("wishlist.agent.title")}</h2>
          <p className="text-fg-muted mt-0.5">{t("wishlist.agent.description")}</p>
        </div>
      </Panel>

      {q.isLoading && (
        <div className="py-16 flex justify-center">
          <Spinner label={t("wishlist.loading")} />
        </div>
      )}

      {q.isError && <ErrorBanner tag={t("wishlist.tag")} error={q.error} onRetry={() => void q.refetch()} />}

      {q.isSuccess && items.length === 0 && (
        <EmptyState
          icon="♡"
          headingLevel={2}
          title={t("wishlist.emptyTitle")}
          description={t("wishlist.emptyDescription")}
          action={
            <Link to="/" className="btn btn-primary">
              <span aria-hidden>▶</span> {t("cart.browseCatalog")}
            </Link>
          }
        />
      )}

      {items.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label={t("wishlist.listLabel")}>
          {items.map((item) => (
            <WishlistCard key={item.productId} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}

function WishlistCard({ item }: { item: WishlistItem }) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canUseCart = !!user && hasPermission("cart.use");
  const { add, pendingProductId } = useAddToCart();
  const { toggle, pendingProductId: removing } = useToggleWishlist();
  const update = useUpdateWatch();

  const [priceDrop, setPriceDrop] = useState(item.notifyPriceDrop);
  const [backInStock, setBackInStock] = useState(item.notifyBackInStock);
  const [target, setTarget] = useState(item.targetPrice !== null ? String(item.targetPrice) : "");

  const targetValue = parseTargetPrice(target);
  const invalidTarget = target.trim() !== "" && targetValue === null;
  const dirty =
    priceDrop !== item.notifyPriceDrop ||
    backInStock !== item.notifyBackInStock ||
    targetValue !== item.targetPrice;
  const outOfStock = item.stock <= 0;
  const reached = reachedTarget(item);
  const idBase = `wish-${item.productId}`;

  return (
    <li>
      <Panel corners padding="none" className="h-full flex flex-col overflow-hidden">
        <div className="flex gap-3 p-4">
          <Link
            to={`/product/${item.productId}`}
            tabIndex={-1}
            aria-hidden
            className="w-20 h-20 shrink-0 border border-line bg-ink-800 overflow-hidden"
          >
            <ProductImage imageUrl={item.imageUrl} category={item.category} alt="" className="w-full h-full object-cover" />
          </Link>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap gap-1.5">
              {item.category && <Chip tone="cyan">{item.category}</Chip>}
              {outOfStock ? (
                <Chip tone="red">{t("catalog.outOfStock")}</Chip>
              ) : (
                <Chip tone="green">{t("wishlist.stock", { count: item.stock })}</Chip>
              )}
              {!item.isActive && <Chip tone="red">{t("product.inactive")}</Chip>}
              {reached && <Chip tone="magenta">{t("wishlist.targetReached")}</Chip>}
            </div>
            <h3 className="mt-1.5">
              <Link
                to={`/product/${item.productId}`}
                className="font-display font-semibold hover:text-neon-cyan transition-colors break-words"
              >
                {item.title}
              </Link>
            </h3>
            <div className="flex items-baseline justify-between gap-2 mt-1">
              <span className="font-display font-bold text-xl text-neon-cyan">{formatPrice(item.price)}</span>
              <span className="text-[0.7rem] text-fg-muted font-mono">
                {t("wishlist.addedAt", { date: formatDate(item.addedAtUtc) })}
              </span>
            </div>
          </div>
        </div>

        <form
          className="border-t border-line px-4 py-3 space-y-2.5 flex-1"
          aria-label={t("wishlist.watch.formLabel", { title: item.title })}
          onSubmit={(event) => {
            event.preventDefault();
            if (!dirty || invalidTarget) return;
            update.mutate({
              productId: item.productId,
              title: item.title,
              watch: { notifyPriceDrop: priceDrop, notifyBackInStock: backInStock, targetPrice: targetValue },
            });
          }}
        >
          <fieldset className="space-y-2">
            <legend className="font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-muted mb-1">
              {t("wishlist.watch.legend")}
            </legend>
            <label className="flex items-center gap-2 text-sm cursor-pointer min-h-[24px]">
              <input
                type="checkbox"
                checked={priceDrop}
                onChange={(e) => setPriceDrop(e.target.checked)}
                className="accent-[color:var(--neon-magenta)] w-5 h-5"
              />
              {t("wishlist.watch.priceDrop")}
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer min-h-[24px]">
              <input
                type="checkbox"
                checked={backInStock}
                onChange={(e) => setBackInStock(e.target.checked)}
                className="accent-[color:var(--neon-magenta)] w-5 h-5"
              />
              {t("wishlist.watch.backInStock")}
            </label>
          </fieldset>
          <div>
            <label htmlFor={`${idBase}-target`} className="label">
              {t("wishlist.watch.target")}
            </label>
            <input
              id={`${idBase}-target`}
              type="text"
              inputMode="decimal"
              className="input"
              placeholder={t("wishlist.watch.targetPlaceholder")}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              aria-invalid={invalidTarget || undefined}
              aria-describedby={`${idBase}-target-hint`}
            />
            <p id={`${idBase}-target-hint`} className={`text-[0.7rem] mt-1 ${invalidTarget ? "text-neon-red" : "text-fg-muted"}`}>
              {invalidTarget ? t("wishlist.watch.targetInvalid") : t("wishlist.watch.targetHint")}
            </p>
          </div>
          {update.isError && update.variables?.productId === item.productId && (
            <ErrorBanner error={update.error} onDismiss={() => update.reset()} />
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              type="submit"
              size="sm"
              variant="primary"
              disabled={!dirty || invalidTarget}
              loading={update.isPending && update.variables?.productId === item.productId}
              loadingLabel={t("wishlist.watch.saving")}
            >
              {t("wishlist.watch.save")}
            </Button>
            {canUseCart && (
              <Button
                size="sm"
                variant="magenta"
                disabled={outOfStock || !item.isActive}
                loading={pendingProductId === item.productId}
                aria-label={t("wishlist.addToCart", { title: item.title })}
                onClick={() => add({ productId: item.productId, title: item.title })}
              >
                <span aria-hidden>▶</span> {t("wishlist.addToCartShort")}
              </Button>
            )}
            <Button
              size="sm"
              variant="danger"
              loading={removing === item.productId}
              aria-label={t("wishlist.button.remove", { title: item.title })}
              onClick={() => toggle({ productId: item.productId, title: item.title, inList: true })}
            >
              {t("wishlist.button.removeShort")}
            </Button>
          </div>
        </form>
      </Panel>
    </li>
  );
}
