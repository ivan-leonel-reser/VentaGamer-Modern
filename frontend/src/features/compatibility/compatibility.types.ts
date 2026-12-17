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

/* ------------------------------------------------------------------ *
 * U7 — Optimizador exacto (branch and bound en paralelo).
 * `POST /api/compatibility/optimize` (shape verificado con curl).
 * ------------------------------------------------------------------ */

export type OptimizeRequest = {
  budget: number;
  useCase: string;
  ownedProductIds?: number[];
  /** Cuantas opciones devolver (la UI pide 3). */
  top?: number;
  /** Repartir la busqueda en varios workers. */
  parallel?: boolean;
};

export type OptimizeOption = {
  /** 1 = la mejor. */
  rank: number;
  /** Utilidad del armado para el caso de uso (mas alto = mejor). */
  score: number;
  build: BuildResponse;
};

export type OptimizeStats = {
  nodesExplored: number;
  pruned: number;
  workers: number;
  workItems: number;
  /** Tiempo real de la busqueda (en paralelo si `parallel`). */
  elapsedMs: number;
  /** Tiempo de la misma busqueda en un solo hilo (base del speedup). */
  sequentialMs: number;
  /** `true` ⇒ se recorrio todo el espacio: el optimo es demostrable. */
  exhaustive: boolean;
};

export type OptimizeResponse = {
  options: OptimizeOption[];
  /** Score del armado greedy (`/compatibility/build`) para comparar. */
  greedyScore: number;
  /** Mejora porcentual de la mejor opcion sobre el greedy. */
  improvementPct: number;
  stats: OptimizeStats;
};

/* ------------------------------------------------------------------ *
 * U6 — Negociacion multiagente FIPA-ACL (Contract Net).
 * `POST /api/compatibility/negotiate` (contrato acordado; 404 = no desplegado).
 * ------------------------------------------------------------------ */

export type FipaPerformative =
  | "cfp"
  | "propose"
  | "refuse"
  | "accept-proposal"
  | "reject-proposal"
  | "inform-done"
  | "failure";

export type NegotiateRequest = BuildRequest;

/** Campos que usa el panel; el backend puede mandar mas (se ignoran). */
export type FipaContent =
  | string
  | {
      componentType?: string;
      bandMax?: number;
      affordable?: number;
      productId?: number;
      title?: string;
      brand?: string;
      price?: number;
      reason?: string;
      result?: string;
      [key: string]: unknown;
    }
  | null;

export type FipaMessage = {
  seq: number;
  performative: FipaPerformative | string;
  sender: string;
  receivers: string[];
  conversationId: string;
  inReplyTo: string | null;
  /** Contenido en la ontologia ventagamer-pc-v1: objeto JSON (cfp, propose, ...) o texto. */
  content: FipaContent;
  /** Milisegundos desde el inicio de la negociacion. */
  atMs: number;
};

export type NegotiationAgent = {
  name: string;
  /** `"buyer"`, `"seller"`… (lo define el backend). */
  kind: string;
  componentTypes: (ComponentType | string)[];
};

export type NegotiateResponse = {
  build: BuildResponse;
  transcript: FipaMessage[];
  rounds: number;
  agents: NegotiationAgent[];
  elapsedMs: number;
};
