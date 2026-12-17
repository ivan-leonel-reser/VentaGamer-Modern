import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button } from "../../components/ui/Button";
import { Chip } from "../../components/ui/Chip";
import { Panel } from "../../components/ui/Panel";
import { ProductImage } from "../../components/ui/ProductImage";
import { SectionHeader } from "../../components/ui/SectionHeader";
import { formatPrice } from "../../lib/format";
import { queryKeys } from "../../lib/queryKeys";
import { useAddToCart } from "../cart/useAddToCart";
import { WishlistButton } from "../wishlist/WishlistButton";
import { getBoughtTogether, visibleBoughtTogether } from "./boughtTogether.api";

const TAKE = 4;

/**
 * "Comprados juntos": productos que aparecieron en los mismos pedidos que este
 * (`confidence` = pedidos compartidos / pedidos con este producto). Se oculta
 * entero si no hay datos o si el endpoint falla: es un extra, no puede romper
 * la ficha.
 */
export function BoughtTogetherSection({ productId }: { productId: number }) {
  const { t } = useTranslation();
  const { add, pendingProductId } = useAddToCart();
  const q = useQuery({
    queryKey: queryKeys.products.boughtTogether(productId, TAKE),
    queryFn: () => getBoughtTogether(productId, TAKE),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const items = visibleBoughtTogether(q.data);
  if (items.length === 0) return null;

  return (
    <section aria-labelledby="bought-together-title" className="space-y-4">
      <div id="bought-together-title">
        <SectionHeader
          eyebrow={t("product.boughtTogether.eyebrow")}
          title={t("product.boughtTogether.title")}
          subtitle={t("product.boughtTogether.subtitle", { count: q.data?.basedOnOrders ?? 0 })}
          accent="magenta"
        />
      </div>
      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {items.map(({ product, sharedOrders, confidence }) => (
          <li key={product.id}>
            <Panel corners padding="none" className="h-full flex flex-col overflow-hidden relative">
              <WishlistButton productId={product.id} title={product.title} className="absolute top-2 right-2 z-10" />
              <Link
                to={`/product/${product.id}`}
                tabIndex={-1}
                aria-hidden
                className="block aspect-[4/3] bg-ink-800 overflow-hidden"
              >
                <ProductImage imageUrl={product.imageUrl} category={product.category} alt="" className="w-full h-full object-cover" />
              </Link>
              <div className="p-3 flex flex-col gap-2 flex-1">
                <div className="flex flex-wrap gap-1.5">
                  <Chip tone="cyan">{product.category}</Chip>
                  <Chip tone="magenta">
                    {t("product.boughtTogether.confidence", { percent: Math.round(confidence * 100) })}
                  </Chip>
                </div>
                <Link
                  to={`/product/${product.id}`}
                  className="font-display font-semibold text-sm hover:text-neon-cyan transition-colors"
                >
                  {product.title}
                </Link>
                <p className="text-xs text-fg-muted">
                  {t("product.boughtTogether.shared", { count: sharedOrders })}
                </p>
                <div className="mt-auto flex items-center justify-between gap-2">
                  <span className="font-display font-bold text-neon-cyan">{formatPrice(product.price)}</span>
                  <Button
                    size="sm"
                    variant="magenta"
                    disabled={product.stock <= 0}
                    loading={pendingProductId === product.id}
                    aria-label={t("product.boughtTogether.add", { title: product.title })}
                    onClick={() => add({ productId: product.id, title: product.title })}
                  >
                    <span aria-hidden>+</span> {t("product.boughtTogether.addShort")}
                  </Button>
                </div>
              </div>
            </Panel>
          </li>
        ))}
      </ul>
    </section>
  );
}
