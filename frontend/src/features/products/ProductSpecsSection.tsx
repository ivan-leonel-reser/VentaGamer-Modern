import { useQueries } from "@tanstack/react-query";
import { Chip } from "../../components/ui/Chip";
import { Panel } from "../../components/ui/Panel";
import { Spinner } from "../../components/ui/Spinner";
import { getCompatibleWith } from "../compatibility/compatibility.api";
import type { ComponentType } from "../compatibility/compatibility.types";
import {
  COMPONENT_TYPE_LABEL,
  RELATED_TYPES,
  componentTypeLabel,
} from "../compatibility/componentTypes";
import { OptionCard } from "../compatibility/OptionCard";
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
 * Etiqueta + unidad de cada campo, en orden de lectura.
 *
 * Verificado 1:1 contra `GET /api/products/{id}/spec`: los nombres que ya
 * estaban en esta tabla coinciden con el DTO real; lo que faltaba era
 * `description` y `chips`, que el backend sí manda y ahora se muestran arriba
 * de la tabla.
 */
const SPEC_FIELDS: {
  key: SpecFieldKey;
  label: string;
  format?: (value: string | number | boolean) => string;
}[] = [
  { key: "brand", label: "Marca" },
  { key: "model", label: "Modelo" },
  { key: "socket", label: "Socket" },
  { key: "chipset", label: "Chipset" },
  { key: "cores", label: "Núcleos" },
  { key: "threads", label: "Hilos" },
  { key: "boostClockGhz", label: "Boost clock", format: (v) => `${v} GHz` },
  { key: "memoryType", label: "Tipo de memoria" },
  { key: "memorySpeedMhz", label: "Velocidad de memoria", format: (v) => `${v} MHz` },
  { key: "memoryCapacityGb", label: "Capacidad", format: (v) => `${v} GB` },
  { key: "memoryModules", label: "Módulos del kit" },
  { key: "memorySlots", label: "Slots de RAM" },
  { key: "maxMemoryGb", label: "RAM máxima", format: (v) => `${v} GB` },
  { key: "vramGb", label: "VRAM", format: (v) => `${v} GB` },
  { key: "pcieVersion", label: "PCIe" },
  { key: "formFactor", label: "Form factor" },
  { key: "supportedFormFactors", label: "Form factors que admite" },
  { key: "storageInterface", label: "Interfaz" },
  { key: "storageCapacityGb", label: "Almacenamiento", format: (v) => `${v} GB` },
  { key: "m2Slots", label: "Slots M.2" },
  { key: "sataPorts", label: "Puertos SATA" },
  { key: "powerWatts", label: "Potencia", format: (v) => `${v} W` },
  { key: "efficiencyRating", label: "Certificación" },
  { key: "tdpWatts", label: "TDP", format: (v) => `${v} W` },
  { key: "recommendedPsuWatts", label: "Fuente recomendada", format: (v) => `${v} W` },
  { key: "coolerTdpRating", label: "Disipación del cooler", format: (v) => `${v} W` },
  { key: "supportedSockets", label: "Sockets que soporta" },
  { key: "lengthMm", label: "Largo", format: (v) => `${v} mm` },
  { key: "heightMm", label: "Alto", format: (v) => `${v} mm` },
  { key: "maxGpuLengthMm", label: "Largo máx. de GPU", format: (v) => `${v} mm` },
  { key: "maxCoolerHeightMm", label: "Alto máx. de cooler", format: (v) => `${v} mm` },
  {
    key: "hasIntegratedGraphics",
    label: "Gráficos integrados",
    format: (v) => (v ? "Sí" : "No"),
  },
  {
    key: "requiresCooler",
    label: "Necesita cooler aparte",
    format: (v) => (v ? "Sí" : "No"),
  },
];

type SpecsProps = {
  spec?: ProductSpec | null;
  className?: string;
};

/**
 * Ficha técnica del producto: descripción, specs clave como chips y la tabla
 * completa con unidades. Sin `spec` (una consola, un juego) no renderiza nada.
 */
export function ProductSpecsSection({ spec, className = "" }: SpecsProps) {
  if (!spec) return null;

  const rows = SPEC_FIELDS.flatMap(({ key, label, format }) => {
    const value = spec[key];
    if (value === null || value === undefined || value === "") return [];
    const text = format ? format(value) : String(value);
    return [{ key: String(key), label, text }];
  });

  if (rows.length === 0) return null;

  const typeLabel =
    typeof spec.componentType === "string"
      ? COMPONENT_TYPE_LABEL[spec.componentType as ComponentType] ?? spec.componentType
      : null;
  const chips = spec.chips ?? [];

  return (
    <Panel padding="none" className={`overflow-hidden ${className}`}>
      <div className="px-5 py-3 border-b border-line bg-ink-700/40 flex items-center justify-between gap-3">
        <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan">
          // ESPECIFICACIONES
        </div>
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
export function ProductCompatibilitySection({
  productId,
  spec,
  className = "",
}: CompatibilityProps) {
  const componentType = spec?.componentType as ComponentType | undefined;
  const relatedTypes = componentType ? RELATED_TYPES[componentType] ?? [] : [];

  const results = useQueries({
    queries: relatedTypes.map((type) => ({
      queryKey: ["compatibility", "compatible-with", productId, type],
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
          <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-magenta">
            // COMPATIBILIDAD
          </div>
          <p className="text-sm text-fg-muted mt-0.5">
            Compatible con estos componentes, según las reglas del motor.
          </p>
        </div>
        {loading && <Spinner label="buscando_compatibles" />}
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
