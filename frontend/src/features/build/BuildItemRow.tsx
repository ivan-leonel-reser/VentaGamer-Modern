import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Chip } from "../../components/ui/Chip";
import { ProductImage } from "../../components/ui/ProductImage";
import { formatPrice } from "../../lib/format";
import type { BuildItem } from "../compatibility/compatibility.types";
import { componentTypeCategory, componentTypeLabel } from "../compatibility/componentTypes";

/** Fila de un componente elegido (misma pinta en los dos modos del armador). */
export function BuildItemRow({ item }: { item: BuildItem }) {
  const { t } = useTranslation();
  return (
    <li className="flex items-start gap-3 px-4 py-3 border-b border-line/60 last:border-b-0">
      <Link
        to={`/product/${item.productId}`}
        className="w-12 h-12 shrink-0 border border-line bg-ink-800 overflow-hidden"
        tabIndex={-1}
        aria-hidden
      >
        <ProductImage
          imageUrl={item.imageUrl}
          category={componentTypeCategory(item.componentType)}
          alt=""
          className="w-full h-full object-cover"
        />
      </Link>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip tone="cyan">{componentTypeLabel(item.componentType)}</Chip>
          {item.alreadyOwned && <Chip tone="green">{t("build.alreadyOwned")}</Chip>}
        </div>
        <Link
          to={`/product/${item.productId}`}
          className="font-display font-semibold text-sm hover:text-neon-cyan transition-colors block mt-1"
        >
          {item.title}
        </Link>
        <p className="text-xs text-fg-muted leading-snug mt-0.5">{item.reason}</p>
      </div>

      <div className="text-right shrink-0">
        <div
          className={`font-display font-bold ${item.alreadyOwned ? "text-fg-muted line-through" : "text-neon-cyan"}`}
        >
          {item.alreadyOwned && <span className="sr-only">{t("build.notCharged")} </span>}
          {formatPrice(item.price)}
        </div>
      </div>
    </li>
  );
}
