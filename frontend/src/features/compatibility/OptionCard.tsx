import { Link } from "react-router-dom";
import { Button } from "../../components/ui/Button";
import { Chip } from "../../components/ui/Chip";
import { ProductImage } from "../../components/ui/ProductImage";
import { formatPrice } from "../../lib/format";
import type { CompatibilityOption, CompatibilityProfile } from "./compatibility.types";

/* ------------------------------------------------------------------ *
 * Avisos de holgura (R16)
 * ------------------------------------------------------------------ */

/**
 * "La placa de video entra por 2 mm."
 *
 * §2.4: que algo entre no significa que entre bien. El candidato se ofrece
 * igual, pero con el aviso a la vista — ni ocultarlo ni bloquear la venta.
 */
export function WarningNotes({
  warnings,
  className = "",
}: {
  warnings: readonly string[];
  className?: string;
}) {
  if (warnings.length === 0) return null;
  return (
    <ul
      className={`border border-neon-yellow/40 bg-neon-yellow/5 px-2.5 py-1.5 space-y-1 ${className}`}
    >
      {warnings.map((warning) => (
        <li
          key={warning}
          className="font-mono text-[0.68rem] leading-snug text-neon-yellow flex gap-1.5"
        >
          <span aria-hidden>⚠</span>
          <span className="min-w-0">{warning}</span>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ *
 * Perfil de restricciones acumuladas
 * ------------------------------------------------------------------ */

/**
 * `"socket=AM4 | memoria=DDR4 | PSU>=175W"` → chips.
 *
 * Es la parte visible de §2.2: cada ítem que entra al carrito estrecha el
 * universo, y el usuario tiene que poder ver QUÉ quedó fijado.
 */
export function ProfileSummary({
  profile,
  className = "",
}: {
  profile: CompatibilityProfile;
  className?: string;
}) {
  const parts = profile.summary
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <span className="font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-muted">
        Ya fijaste:
      </span>
      {parts.map((part) => (
        <Chip key={part} tone="magenta">
          {part}
        </Chip>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Card de candidato
 * ------------------------------------------------------------------ */

type OptionCardProps = {
  option: CompatibilityOption;
  /** Sin handler la card queda informativa (detalle de producto). */
  onAction?: (option: CompatibilityOption) => void;
  actionLabel?: string;
  busy?: boolean;
  disabled?: boolean;
  /** Marca la opción como ya elegida (armador paso a paso). */
  selected?: boolean;
  maxChips?: number;
  className?: string;
};

/**
 * Candidato compatible: imagen, título, specs clave, el motivo en castellano
 * que devuelve el motor y los avisos de holgura.
 */
export function OptionCard({
  option,
  onAction,
  actionLabel = "+ Agregar",
  busy = false,
  disabled = false,
  selected = false,
  maxChips = 4,
  className = "",
}: OptionCardProps) {
  const chips = (option.chips ?? []).slice(0, maxChips);

  return (
    <article
      className={`panel p-3 flex flex-col gap-2.5 transition-all ${
        selected ? "panel-glow" : "hover:panel-glow"
      } ${className}`}
    >
      <div className="flex gap-3">
        <Link
          to={`/product/${option.productId}`}
          className="w-16 h-16 shrink-0 border border-line bg-ink-800 overflow-hidden"
          aria-label={`Ver ficha de ${option.title}`}
        >
          <ProductImage
            imageUrl={option.imageUrl}
            category={option.category}
            alt={option.title}
            className="w-full h-full object-cover"
          />
        </Link>

        <div className="min-w-0 flex-1">
          <h4 className="font-display font-semibold text-sm leading-tight line-clamp-2">
            <Link
              to={`/product/${option.productId}`}
              className="hover:text-neon-cyan transition-colors"
            >
              {option.title}
            </Link>
          </h4>
          {chips.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {chips.map((chip) => (
                <Chip key={`${chip.label}-${chip.value}`} tone="muted">
                  {chip.label} · {chip.value}
                </Chip>
              ))}
            </div>
          )}
        </div>
      </div>

      <p className="text-xs text-fg-muted leading-snug">
        <span className="text-neon-green" aria-hidden>
          ✓{" "}
        </span>
        {option.reason}
      </p>

      <WarningNotes warnings={option.warnings} />

      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        <div>
          <div className="font-mono text-[0.55rem] uppercase tracking-widest2 text-fg-dim">
            precio
          </div>
          <div className="font-display font-bold text-lg text-neon-cyan">
            {formatPrice(option.price)}
          </div>
        </div>
        {onAction && (
          <Button
            variant={selected ? "ghost" : "primary"}
            size="sm"
            loading={busy}
            disabled={disabled || option.stock === 0}
            onClick={() => onAction(option)}
          >
            {option.stock === 0 ? "sin stock" : actionLabel}
          </Button>
        )}
      </div>
    </article>
  );
}
