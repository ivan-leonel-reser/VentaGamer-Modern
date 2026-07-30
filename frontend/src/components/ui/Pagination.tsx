import { Button } from "./Button";

type Props = {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  /** Oculta el bloque si hay una sola pagina. Default `true`. */
  hideWhenSingle?: boolean;
  /** Deshabilita ambos botones (ej. mientras refetchea). */
  disabled?: boolean;
  className?: string;
  /** Texto accesible del nav. */
  label?: string;
};

/**
 * Paginador unico del proyecto (antes estaba copiado en Catalog,
 * AdminProducts y Audit con el mismo markup).
 */
export function Pagination({
  page,
  totalPages,
  onPageChange,
  hideWhenSingle = true,
  disabled = false,
  className = "",
  label = "Paginación",
}: Props) {
  if (hideWhenSingle && totalPages <= 1) return null;

  const safeTotal = Math.max(1, totalPages);
  const atStart = page <= 1;
  const atEnd = page >= safeTotal;

  return (
    <nav
      aria-label={label}
      className={`flex items-center justify-center gap-3 pt-2 font-mono text-xs uppercase tracking-widest2 ${className}`}
    >
      <Button
        variant="ghost"
        size="sm"
        type="button"
        onClick={() => onPageChange(Math.max(1, page - 1))}
        disabled={disabled || atStart}
        aria-label="Página anterior"
      >
        ← prev
      </Button>
      <span className="text-neon-cyan" aria-live="polite">
        PAGE {page.toString().padStart(2, "0")} /{" "}
        {safeTotal.toString().padStart(2, "0")}
      </span>
      <Button
        variant="ghost"
        size="sm"
        type="button"
        onClick={() => onPageChange(Math.min(safeTotal, page + 1))}
        disabled={disabled || atEnd}
        aria-label="Página siguiente"
      >
        next →
      </Button>
    </nav>
  );
}
