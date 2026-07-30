/**
 * Diccionarios del enum `ComponentType`: etiquetas en castellano, el puente
 * hacia las categorías del catálogo y los órdenes que usa la UI.
 *
 * **Por qué existe el puente tipo ⇄ categoría:** `GET /api/products` NO acepta
 * un filtro por `componentType` (se verificó: `?componentType=Cpu` devuelve los
 * 105 productos igual). Sí acepta `category`, con match exacto. Como el seed
 * mapea 1:1 cada `ComponentType` a una categoría, el filtro del catálogo
 * traduce el tipo a categoría y reusa la query paginada de siempre, en vez de
 * romper la paginación yéndose a `/compatibility/candidates`.
 */

import type { ComponentType } from "../products/product.types";

/** Nombre largo, para títulos y encabezados de grupo. */
export const COMPONENT_TYPE_LABEL: Record<ComponentType, string> = {
  Cpu: "Procesador",
  Motherboard: "Placa madre",
  Ram: "Memoria RAM",
  Gpu: "Placa de video",
  Storage: "Almacenamiento",
  PowerSupply: "Fuente",
  Case: "Gabinete",
  Cooler: "Refrigeración",
  Monitor: "Monitor",
  Peripheral: "Periférico",
};

/** Nombre corto, para chips y pasos del armador. */
export const COMPONENT_TYPE_SHORT: Record<ComponentType, string> = {
  Cpu: "CPU",
  Motherboard: "Mother",
  Ram: "RAM",
  Gpu: "GPU",
  Storage: "Disco",
  PowerSupply: "Fuente",
  Case: "Gabinete",
  Cooler: "Cooler",
  Monitor: "Monitor",
  Peripheral: "Periféricos",
};

/** Categoría del catálogo que corresponde a cada tipo (match exacto del seed). */
export const COMPONENT_TYPE_CATEGORY: Record<ComponentType, string> = {
  Cpu: "Procesadores",
  Motherboard: "Motherboards",
  Ram: "Memorias RAM",
  Gpu: "Placas de video",
  Storage: "Almacenamiento",
  PowerSupply: "Fuentes",
  Case: "Gabinetes",
  Cooler: "Refrigeracion",
  Monitor: "Monitores",
  Peripheral: "Perifericos",
};

const CATEGORY_TO_TYPE = new Map<string, ComponentType>(
  (Object.entries(COMPONENT_TYPE_CATEGORY) as [ComponentType, string][]).map(
    ([type, category]) => [normalize(category), type]
  )
);

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

/**
 * Categoría → tipo de componente. Devuelve `null` para las categorías legacy
 * (Consolas, Juegos, Teclados…), que no participan del motor.
 */
export function categoryToComponentType(
  category: string | null | undefined
): ComponentType | null {
  if (!category) return null;
  return CATEGORY_TO_TYPE.get(normalize(category)) ?? null;
}

/** Tipos que participan de las reglas de compatibilidad (§1.1). */
export const PC_BUILD_TYPES: ComponentType[] = [
  "Cpu",
  "Motherboard",
  "Ram",
  "Gpu",
  "Storage",
  "PowerSupply",
  "Case",
  "Cooler",
];

/** `Monitor` y `Peripheral` no bloquean un armado: no cuentan como "build". */
export function isBuildComponent(
  type: ComponentType | string | null | undefined
): type is ComponentType {
  return !!type && (PC_BUILD_TYPES as string[]).includes(type);
}

/** Orden del armador paso a paso (§5). */
export const BUILD_STEP_ORDER: ComponentType[] = [
  "Cpu",
  "Motherboard",
  "Ram",
  "Gpu",
  "Storage",
  "PowerSupply",
  "Case",
  "Cooler",
];

/** Todos los tipos, en el orden en que se muestran los chips del catálogo. */
export const CATALOG_FILTER_TYPES: ComponentType[] = [
  ...BUILD_STEP_ORDER,
  "Monitor",
  "Peripheral",
];

/**
 * Qué tipos tiene sentido ofrecer en la ficha de un producto.
 * (`Monitor` / `Peripheral` no tienen relaciones: la sección no se muestra.)
 */
export const RELATED_TYPES: Record<ComponentType, ComponentType[]> = {
  Cpu: ["Motherboard", "Ram", "Cooler"],
  Motherboard: ["Cpu", "Ram", "Storage", "Case"],
  Ram: ["Motherboard", "Cpu"],
  Gpu: ["Case", "PowerSupply"],
  Storage: ["Motherboard"],
  PowerSupply: ["Gpu", "Cpu"],
  Case: ["Motherboard", "Gpu", "Cooler"],
  Cooler: ["Cpu", "Case"],
  Monitor: [],
  Peripheral: [],
};

/** Etiquetas de `GET /compatibility/use-cases` (el backend manda solo la clave). */
export const USE_CASE_LABEL: Record<string, string> = {
  gaming1080: "Gaming 1080p",
  gaming1440: "Gaming 1440p",
  gaming4k: "Gaming 4K",
  oficina: "Oficina / uso general",
  streaming: "Streaming",
  edicion: "Edición y creación",
};

export function labelForUseCase(key: string): string {
  return USE_CASE_LABEL[key] ?? key;
}

/** Etiqueta segura para un tipo que puede venir como string suelto. */
export function componentTypeLabel(
  type: ComponentType | string | null | undefined
): string {
  if (!type) return "Componente";
  return COMPONENT_TYPE_LABEL[type as ComponentType] ?? type;
}

/** Categoría (para el fallback de imagen) de un tipo que puede ser string. */
export function componentTypeCategory(
  type: ComponentType | string | null | undefined
): string | undefined {
  if (!type) return undefined;
  return COMPONENT_TYPE_CATEGORY[type as ComponentType];
}
