import { useTranslation } from "react-i18next";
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

/** Paginador unico del proyecto. */
export function Pagination({
  page,
  totalPages,
  onPageChange,
  hideWhenSingle = true,
  disabled = false,
  className = "",
  label,
}: Props) {
  const { t } = useTranslation();
  if (hideWhenSingle && totalPages <= 1) return null;

  const safeTotal = Math.max(1, totalPages);
  const atStart = page <= 1;
  const atEnd = page >= safeTotal;

  return (
    <nav
      aria-label={label ?? t("common.pagination.label")}
      className={`flex items-center justify-center gap-3 pt-2 font-mono text-xs uppercase tracking-widest2 ${className}`}
    >
      <Button
        variant="ghost"
        size="sm"
        onClick={() => onPageChange(Math.max(1, page - 1))}
        disabled={disabled || atStart}
        aria-label={t("common.pagination.previousAria")}
      >
        <span aria-hidden>←</span> {t("common.pagination.previous")}
      </Button>
      <span className="text-neon-cyan" aria-live="polite" aria-atomic="true">
        {t("common.pagination.status", { page, total: safeTotal })}
      </span>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => onPageChange(Math.min(safeTotal, page + 1))}
        disabled={disabled || atEnd}
        aria-label={t("common.pagination.nextAria")}
      >
        {t("common.pagination.next")} <span aria-hidden>→</span>
      </Button>
    </nav>
  );
}
