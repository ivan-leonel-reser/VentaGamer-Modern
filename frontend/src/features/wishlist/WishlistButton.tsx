import { useTranslation } from "react-i18next";
import { useAuthStore } from "../auth/auth.store";
import { useCanUseWishlist, useToggleWishlist, useWishlistIds } from "./useWishlist";

type Props = {
  productId: number;
  title: string;
  /** `overlay`: botón cuadrado sobre la imagen de la tarjeta. `inline`: con texto (detalle). */
  variant?: "overlay" | "inline";
  className?: string;
};

/**
 * Corazón de la lista de deseos. Es un toggle (`aria-pressed`) con nombre
 * accesible que incluye el producto: en una grilla de 12 tarjetas, doce
 * botones "Agregar a deseos" sin contexto no le sirven al lector de pantalla.
 *
 * Sin sesión se muestra igual (invita a ingresar); con sesión pero sin
 * `wishlist.use` (ej. admin) no se muestra.
 */
export function WishlistButton({ productId, title, variant = "overlay", className = "" }: Props) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const canUse = useCanUseWishlist();
  const ids = useWishlistIds();
  const { toggle, pendingProductId } = useToggleWishlist();

  if (user && !canUse) return null;

  const inList = ids.has(productId);
  const pending = pendingProductId === productId;
  const label = inList ? t("wishlist.button.remove", { title }) : t("wishlist.button.add", { title });
  const heart = (
    <span aria-hidden className={`text-lg leading-none ${inList ? "text-neon-magenta" : ""}`}>
      {inList ? "♥" : "♡"}
    </span>
  );

  const onClick = () => toggle({ productId, title, inList });

  if (variant === "inline") {
    return (
      <button
        type="button"
        aria-pressed={inList}
        aria-busy={pending || undefined}
        disabled={pending}
        onClick={onClick}
        aria-label={label}
        className={`btn ${inList ? "btn-magenta" : "btn-ghost"} ${className}`}
      >
        {heart}
        {/* El nombre accesible ("Agregar a deseos: X") empieza con este texto (WCAG 2.5.3). */}
        <span>{inList ? t("wishlist.button.removeShort") : t("wishlist.button.addShort")}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      aria-pressed={inList}
      aria-label={label}
      title={label}
      aria-busy={pending || undefined}
      disabled={pending}
      onClick={onClick}
      className={`grid place-items-center w-10 h-10 border bg-ink-900/85 transition-colors ${
        inList ? "border-neon-magenta text-neon-magenta" : "border-line text-fg hover:border-neon-magenta hover:text-neon-magenta"
      } ${className}`}
    >
      {heart}
    </button>
  );
}
