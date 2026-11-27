import { useQueries } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Chip } from "../../components/ui/Chip";
import { Panel } from "../../components/ui/Panel";
import { Spinner } from "../../components/ui/Spinner";
import { getCompatibleWith } from "../compatibility/compatibility.api";
import type { ComponentType } from "../compatibility/compatibility.types";
import { RELATED_TYPES, componentTypeLabel } from "../compatibility/componentTypes";
import { OptionCard } from "../compatibility/OptionCard";
import i18n from "../../lib/i18n";
import { formatNumber } from "../../lib/format";
import { queryKeys } from "../../lib/queryKeys";
import type { ProductSpec } from "./product.types";

/* ------------------------------------------------------------------ *
 * Especificaciones
 * ------------------------------------------------------------------ */

/**
 * Campos escalares de la ficha. `chips` / `description` / `productId` /
 * `title` / `componentType` se renderizan aparte, no como fila de tabla.
 */
type SpecFieldKey = Exclude<
  keyof ProductSpec,
  "chips" | "description" | "productId" | "title" | "componentType"
>;

/**
 * Campos de la ficha, en orden de lectura. La etiqueta sale de
 * `specs.fields.<key>` (traducida); la unidad se formatea con el locale activo.
 *
 * Verificado 1:1 contra `GET /api/products/{id}/spec`.
 */
const SPEC_FIELDS: { key: SpecFieldKey; unit?: "GHz" | "MHz" | "GB" | "W" | "mm" | "bool" }[] = [
  { key: "brand" },
  { key: "model" },
  { key: "socket" },
  { key: "chipset" },
  { key: "cores" },
  { key: "threads" },
  { key: "boostClockGhz", unit: "GHz" },
  { key: "memoryType" },
  { key: "memorySpeedMhz", unit: "MHz" },
  { key: "memoryCapacityGb", unit: "GB" },
  { key: "memoryModules" },
  { key: "memorySlots" },
  { key: "maxMemoryGb", unit: "GB" },
  { key: "vramGb", unit: "GB" },
  { key: "pcieVersion" },
  { key: "formFactor" },
  { key: "supportedFormFactors" },
  { key: "storageInterface" },
  { key: "storageCapacityGb", unit: "GB" },
  { key: "m2Slots" },
  { key: "sataPorts" },
  { key: "powerWatts", unit: "W" },
  { key: "efficiencyRating" },
  { key: "tdpWatts", unit: "W" },
  { key: "recommendedPsuWatts", unit: "W" },
  { key: "coolerTdpRating", unit: "W" },
  { key: "supportedSockets" },
  { key: "lengthMm", unit: "mm" },
  { key: "heightMm", unit: "mm" },
  { key: "maxGpuLengthMm", unit: "mm" },
  { key: "maxCoolerHeightMm", unit: "mm" },
  { key: "hasIntegratedGraphics", unit: "bool" },
  { key: "requiresCooler", unit: "bool" },
];

function formatSpecValue(value: string | number | boolean, unit?: string): string {
  if (unit === "bool") return i18n.t(value ? "common.yes" : "common.no");
  if (unit && typeof value === "number") return `${formatNumber(value)} ${unit}`;
  if (unit) return `${value} ${unit}`;
  return typeof value === "number" ? formatNumber(value) : String(value);
}

type SpecsProps = {
  spec?: ProductSpec | null;
  className?: string;
};

/**
 * Ficha técnica del producto: descripción, specs clave como chips y la tabla
 * completa con unidades. Sin `spec` (una consola, un juego) no renderiza nada.
 */
export function ProductSpecsSection({ spec, className = "" }: SpecsProps) {
  const { t } = useTranslation();
  if (!spec) return null;

  const rows = SPEC_FIELDS.flatMap(({ key, unit }) => {
    const value = spec[key];
    if (value === null || value === undefined || value === "") return [];
    return [{ key: String(key), label: t(`specs.fields.${key}`), text: formatSpecValue(value, unit) }];
  });

  if (rows.length === 0) return null;

  const typeLabel = typeof spec.componentType === "string" ? componentTypeLabel(spec.componentType) : null;
  const chips = spec.chips ?? [];

  return (
    <Panel padding="none" className={`overflow-hidden ${className}`}>
      <div className="px-5 py-3 border-b border-line bg-ink-700/40 flex items-center justify-between gap-3">
        <h2 className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-cyan">{t("specs.title")}</h2>
        {typeLabel && <Chip tone="magenta">{typeLabel}</Chip>}
      </div>

      {(spec.description || chips.length > 0) && (
        <div className="px-5 py-4 border-b border-line/60 space-y-3">
          {spec.description && (
            <p className="text-sm text-fg-muted leading-relaxed max-w-3xl">
              {spec.description}
            </p>
          )}
          {chips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {chips.map((chip) => (
                <Chip key={`${chip.label}-${chip.value}`} tone="cyan">
                  {chip.label} · {chip.value}
                </Chip>
              ))}
            </div>
          )}
        </div>
      )}

      <dl className="grid sm:grid-cols-2 gap-x-6">
        {rows.map((row) => (
          <div
            key={row.key}
            className="flex items-baseline justify-between gap-4 px-5 py-2.5 border-b border-line/60"
          >
            <dt className="font-mono text-[0.7rem] uppercase tracking-widest2 text-fg-muted">
              {row.label}
            </dt>
            <dd className="font-display font-semibold text-sm text-right break-words">
              {row.text}
            </dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

/* ------------------------------------------------------------------ *
 * Compatibilidad
 * ------------------------------------------------------------------ */

/** Cuántos candidatos por tipo se muestran en la ficha. */
const OPTIONS_PER_TYPE = 3;

type CompatibilityProps = {
  productId: number;
  spec?: ProductSpec | null;
  className?: string;
};

/**
 * "Compatible con:" — candidatos reales, agrupados por tipo.
 *
 * **Desajuste de contrato que resuelve esta sección:** el front esperaba un
 * `product.compatibility` precalculado que el backend NUNCA manda, porque la
 * compatibilidad no es una propiedad del producto: es contextual (§2.2, el
 * perfil se arma con TODO lo que hay en el carrito). Acá se consulta
 * `GET /api/products/compatible-with/{id}?type=X` — una request por cada tipo
 * relacionado, porque `type` es obligatorio (sin él el backend responde 400) —
 * y se muestra el motivo en castellano que devuelve el motor.
 */
export function ProductCompatibilitySection({ productId, spec, className = "" }: CompatibilityProps) {
  const { t } = useTranslation();
  const componentType = spec?.componentType as ComponentType | undefined;
  const relatedTypes = componentType ? RELATED_TYPES[componentType] ?? [] : [];

  const results = useQueries({
    queries: relatedTypes.map((type) => ({
      queryKey: queryKeys.compatibility.compatibleWith(productId, type),
      queryFn: () => getCompatibleWith(productId, type, { take: OPTIONS_PER_TYPE }),
      staleTime: 5 * 60 * 1000,
    })),
  });

  // Monitores y periféricos no participan de las reglas: no hay nada que decir.
  if (relatedTypes.length === 0) return null;

  const loading = results.some((result) => result.isLoading);
  const blocks = relatedTypes
    .map((type, index) => ({ type, options: results[index]?.data ?? [] }))
    .filter((block) => block.options.length > 0);

  if (!loading && blocks.length === 0) return null;

  return (
    <Panel padding="none" className={`overflow-hidden ${className}`}>
      <div className="px-5 py-3 border-b border-line bg-ink-700/40 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-magenta">
            {t("specs.compatTitle")}
          </h2>
          <p className="text-sm text-fg-muted mt-0.5">{t("specs.compatDescription")}</p>
        </div>
        {loading && <Spinner label={t("specs.compatLoading")} />}
      </div>

      <div className="p-5 space-y-5">
        {blocks.map((block) => (
          <div key={block.type} className="space-y-2.5">
            <h3 className="font-display font-bold text-sm uppercase tracking-widest2 text-neon-cyan border-b border-line/60 pb-1.5">
              {componentTypeLabel(block.type)}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {block.options.map((option) => (
                <OptionCard key={option.productId} option={option} maxChips={3} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}
