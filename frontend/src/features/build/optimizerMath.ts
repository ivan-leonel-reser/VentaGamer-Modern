import { activeLocale } from "../../lib/locale";
import { toApiError } from "../../lib/errors";
import type { BuildResponse, FipaPerformative, OptimizeStats } from "../compatibility/compatibility.types";

/**
 * Logica pura del optimizador (U7) y de la negociacion FIPA (U6), separada de
 * los componentes para poder testearla sin renderizar.
 */

/**
 * Speedup = tiempo secuencial / tiempo en paralelo. `null` si no se puede
 * calcular (algun tiempo en 0 o invalido). Puede dar < 1: con un espacio de
 * busqueda chico, repartir el trabajo cuesta mas de lo que ahorra (Amdahl).
 */
export function speedup(stats: Pick<OptimizeStats, "elapsedMs" | "sequentialMs">): number | null {
  const { elapsedMs, sequentialMs } = stats;
  if (!Number.isFinite(elapsedMs) || !Number.isFinite(sequentialMs)) return null;
  if (elapsedMs <= 0 || sequentialMs <= 0) return null;
  return sequentialMs / elapsedMs;
}

/** Fraccion (0..1) de nodos descartados por cota sobre el total tocado. */
export function pruneRatio(stats: Pick<OptimizeStats, "nodesExplored" | "pruned">): number {
  const total = stats.nodesExplored + stats.pruned;
  if (!Number.isFinite(total) || total <= 0) return 0;
  return stats.pruned / total;
}

/** Numero con decimales fijos segun el idioma activo (`11,12` / `11.12`). */
export function formatDecimal(value: number | null | undefined, digits = 2, fallback = "—"): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return fallback;
  return new Intl.NumberFormat(activeLocale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

/** Porcentaje desde una fraccion (`0.66` → `"66 %"` segun locale). */
export function formatPercentFraction(value: number, digits = 0): string {
  return new Intl.NumberFormat(activeLocale(), {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export type ChipTone = "cyan" | "magenta" | "green" | "red" | "yellow" | "muted";

const PERFORMATIVE_TONES: Record<FipaPerformative, ChipTone> = {
  cfp: "cyan",
  propose: "magenta",
  refuse: "muted",
  "accept-proposal": "green",
  "reject-proposal": "yellow",
  "inform-done": "green",
  failure: "red",
};

/** Color del chip de cada performativa (las desconocidas, neutras). */
export function performativeTone(performative: string): ChipTone {
  const key = performative.trim().toLowerCase() as FipaPerformative;
  return PERFORMATIVE_TONES[key] ?? "muted";
}

/** Clave i18n de la performativa (`accept-proposal` → `acceptProposal`). */
export function performativeKey(performative: string): string | null {
  const key = performative.trim().toLowerCase();
  if (!(key in PERFORMATIVE_TONES)) return null;
  return key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

/**
 * `true` si el error es "el endpoint no existe" (404 sin un codigo de negocio).
 * Se usa para ocultar la negociacion mientras el backend no la tenga mergeada.
 */
export function isEndpointMissing(err: unknown): boolean {
  const apiError = toApiError(err);
  return apiError.status === 404;
}

/** Ids a comprar de una build (lo que ya se tiene no se agrega al carrito). */
export function itemsToBuy(build: Pick<BuildResponse, "items">) {
  return build.items.filter((item) => !item.alreadyOwned);
}

/**
 * Ids de productos que una opcion cambia respecto de la mejor (rank 1): sirve
 * para resaltar en que se diferencian las alternativas.
 */
export function changedVersus(
  best: Pick<BuildResponse, "items">,
  other: Pick<BuildResponse, "items">
): Set<number> {
  const bestIds = new Set(best.items.map((item) => item.productId));
  return new Set(other.items.filter((item) => !bestIds.has(item.productId)).map((item) => item.productId));
}
