/**
 * Tipo de componente de PC (`docs/compatibilidad-pc.md`, enum `ComponentType`).
 * Se tipa como union + `string` en los DTO de compatibilidad para que un valor
 * nuevo del backend no rompa el build.
 */
export type ComponentType =
  | "Cpu"
  | "Motherboard"
  | "Ram"
  | "Gpu"
  | "Storage"
  | "PowerSupply"
  | "Case"
  | "Cooler"
  | "Monitor"
  | "Peripheral";

/** Spec destacada, ya formateada por el backend (`{ "Socket", "AM4" }`). */
export type SpecChip = {
  label: string;
  value: string;
};

/**
 * Ficha técnica del producto (1:1 con `Product`).
 *
 * Tipada contra `GET /api/products/{id}/spec` y contra el `spec` embebido que
 * ya viene en el listado y en el detalle. Los campos son opcionales porque el
 * backend manda `null` en todo lo que no aplica al tipo (una RAM no tiene
 * `socket`, un gabinete no tiene `cores`).
 */
export type ProductSpec = {
  productId?: number;
  title?: string | null;
  componentType?: ComponentType | string | null;
  brand?: string | null;
  model?: string | null;
  /** Descripción técnica en castellano; el backend la manda dentro del spec. */
  description?: string | null;
  socket?: string | null;
  memoryType?: string | null;
  memorySpeedMhz?: number | null;
  memoryCapacityGb?: number | null;
  memoryModules?: number | null;
  memorySlots?: number | null;
  maxMemoryGb?: number | null;
  formFactor?: string | null;
  supportedFormFactors?: string | null;
  chipset?: string | null;
  tdpWatts?: number | null;
  recommendedPsuWatts?: number | null;
  powerWatts?: number | null;
  efficiencyRating?: string | null;
  hasIntegratedGraphics?: boolean | null;
  requiresCooler?: boolean | null;
  cores?: number | null;
  threads?: number | null;
  boostClockGhz?: number | null;
  vramGb?: number | null;
  lengthMm?: number | null;
  heightMm?: number | null;
  coolerTdpRating?: number | null;
  supportedSockets?: string | null;
  maxGpuLengthMm?: number | null;
  maxCoolerHeightMm?: number | null;
  storageInterface?: string | null;
  storageCapacityGb?: number | null;
  m2Slots?: number | null;
  sataPorts?: number | null;
  pcieVersion?: string | null;
  /** Las 3-5 specs que definen al componente, listas para mostrar como chips. */
  chips?: SpecChip[] | null;
};

export type Product = {
  id: number;
  title: string;
  category: string;
  price: number;
  stock: number;
  imageUrl: string | null;
  isActive: boolean;
  /**
   * Ficha técnica embebida. Viene en el listado y en el detalle; es `null` en
   * los productos que no son componentes de PC (consolas, juegos, sillas).
   *
   * NO existe un `product.compatibility`: la compatibilidad es contextual al
   * carrito, no una propiedad del producto. Ver `features/compatibility/`.
   */
  spec?: ProductSpec | null;
};

export type Paginated<T> = {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};
