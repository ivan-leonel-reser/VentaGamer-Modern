/**
 * Contratos del motor de compatibilidad (`docs/compatibilidad-pc.md`).
 *
 * Todo lo de acá está tipado contra las respuestas REALES de
 * `http://localhost:5050/api/compatibility/*` y `/api/products/*`
 * (verificadas con curl), no contra la spec en prosa.
 */

import type { ComponentType, SpecChip } from "../products/product.types";

export type { ComponentType, SpecChip };

/** Severidad que devuelve cada regla evaluada (R1..R16). */
export type CompatibilitySeverity = "Compatible" | "Incompatible" | "Advertencia";

/** Una regla que falló (o que avisa). Mismo shape en `violations` y `warnings`. */
export type RuleViolation = {
  /** `"R1"`, `"R7"`, `"R16"`… */
  code: string;
  /** Enunciado de la regla, en castellano. */
  rule: string;
  severity: CompatibilitySeverity | string;
  /** Mensaje listo para mostrar ("La GeForce RTX 4090 mide 358mm y…"). */
  message: string;
  /** Productos involucrados en la regla. */
  productIds: number[];
};

/** Item del catálogo ofrecido como candidato compatible. */
export type CompatibilityOption = {
  productId: number;
  title: string;
  category: string;
  componentType: ComponentType | string;
  brand: string | null;
  model: string | null;
  price: number;
  stock: number;
  imageUrl: string | null;
  /** Motivo en castellano ("Compatible: acepta tu memoria DDR4 3200"). */
  reason: string;
  /** Avisos de holgura (R16): "la placa de video entra por 2mm". */
  warnings: string[];
  chips: SpecChip[];
};

/** Un tipo faltante con sus mejores candidatos. Ya viene ordenado por `priority`. */
export type RecommendationGroup = {
  componentType: ComponentType | string;
  /** Etiqueta en castellano ("Placa madre"). */
  label: string;
  /** 0 = lo más urgente. */
  priority: number;
  options: CompatibilityOption[];
};

/**
 * Perfil de restricciones acumuladas (§2.2). Es el "estado" del armado: lo que
 * ya quedó fijado por lo que hay en el carrito.
 */
export type CompatibilityProfile = {
  socket: string | null;
  memoryType: string | null;
  motherboardFormFactor: string | null;
  caseFormFactors: string[];
  /** Techo impuesto por el gabinete elegido. */
  maxGpuLengthMm: number | null;
  /** Piso impuesto por la GPU elegida (§2.3, bidireccionalidad). */
  minGpuLengthMm: number | null;
  maxCoolerHeightMm: number | null;
  minCoolerHeightMm: number | null;
  maxMemorySpeedMhz: number | null;
  requiredPsuWatts: number | null;
  chosenPsuWatts: number | null;
  needsM2Slot: boolean;
  estimatedDrawWatts: number;
  presentTypes: (ComponentType | string)[];
  /** Resumen de una línea: `"socket=AM4 | memoria=DDR4 | PSU>=175W"`. */
  summary: string;
};

/** `GET /api/compatibility/recommendations` */
export type RecommendationsResponse = {
  productId: number;
  productTitle: string;
  componentType: ComponentType | string;
  missingTypes: (ComponentType | string)[];
  /** Conflictos ACTIVOS entre lo que ya está en el carrito. */
  conflicts: string[];
  groups: RecommendationGroup[];
  profile: CompatibilityProfile;
};

/** Item de una build (respuesta de `check` y de `build`). Ojo: sin `category`. */
export type BuildItem = {
  componentType: ComponentType | string;
  productId: number;
  title: string;
  brand: string | null;
  model: string | null;
  price: number;
  stock: number;
  imageUrl: string | null;
  /** `true` ⇒ vino en `ownedProductIds`: no se compra, se usa de restricción. */
  alreadyOwned: boolean;
  reason: string;
};

/** `POST /api/compatibility/check` */
export type CheckResponse = {
  isCompatible: boolean;
  violations: RuleViolation[];
  warnings: RuleViolation[];
  conflicts: string[];
  missingTypes: (ComponentType | string)[];
  items: BuildItem[];
  total: number;
  estimatedWatts: number;
  recommendedPsuWatts: number;
  profile: CompatibilityProfile;
  summary: string;
};

/** `POST /api/compatibility/build` */
export type BuildRequest = {
  budget: number;
  useCase: string;
  ownedProductIds?: number[];
  preferredBrand?: string | null;
};

export type BuildResponse = {
  useCase: string;
  budget: number;
  total: number;
  remaining: number;
  items: BuildItem[];
  missingTypes: (ComponentType | string)[];
  violations: RuleViolation[];
  warnings: RuleViolation[];
  estimatedWatts: number;
  recommendedPsuWatts: number;
  /** Bitácora del greedy con reparación ("Baje de gama Placa de video…"). */
  notes: string[];
  repairIterations: number;
  summary: string;
};

/** `GET /api/compatibility/rules` */
export type CompatibilityRule = {
  code: string;
  rule: string;
};
