import { useTranslation } from "react-i18next";

/**
 * Indicador de carga. Es `role="status"`: el lector anuncia el texto (antes
 * era un div mudo con un "LOADING" decorativo).
 */
export function Spinner({ label }: { label?: string }) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      className="flex items-center gap-3 text-neon-cyan font-mono text-xs tracking-widest2 uppercase"
    >
      <div aria-hidden className="relative w-4 h-4">
        <span className="absolute inset-0 border border-neon-cyan/40" />
        <span className="absolute inset-0 border-t border-neon-cyan animate-spin" />
      </div>
      <span className="animate-glow-pulse">
        <span aria-hidden>&gt; </span>
        {label ?? t("common.loading")}
      </span>
    </div>
  );
}
