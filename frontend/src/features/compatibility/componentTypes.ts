/**
 * Diccionarios del enum `ComponentType`: etiquetas traducidas (i18n), el puente
 * hacia las categorías del catálogo y los órdenes que usa la UI.
 *
 * **Por qué existe el puente tipo ⇄ categoría:** `GET /api/products` NO acepta
 * un filtro por `componentType` (se verificó: `?componentType=Cpu` devuelve los
 * 105 productos igual). Sí acepta `category`, con match exacto. Como el seed
 * mapea 1:1 cada `ComponentType` a una categoría, el filtro del catálogo
 * traduce el tipo a categoría y reusa la query paginada de siempre, en vez de
 * romper la paginación yéndose a `/compatibility/candidates`.
 */

import i18n from "../../lib/i18n";
import type { ComponentType } from "../products/product.types";

/** Tipos conocidos (para validar strings sueltos que manda el backend). */
const KNOWN_TYPES = new Set<string>([
  "Cpu",
  "Motherboard",
  "Ram",
  "Gpu",
  "Storage",
  "PowerSupply",
  "Case",
  "Cooler",
  "Monitor",
  "Peripheral",
]);

/** Nombre corto traducido, para chips y pasos del armador. */
export function componentTypeShort(type: ComponentType | string | null | undefined): string {
  if (!type) return i18n.t("compat.types.fallback");
  return KNOWN_TYPES.has(type) ? i18n.t(`compat.types.short.${type}`) : type;
}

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

/** Casos de uso que el front sabe nombrar (`GET /compatibility/use-cases` manda la clave). */
const KNOWN_USE_CASES = new Set([
  "gaming1080",
  "gaming1440",
  "gaming4k",
  "oficina",
  "streaming",
  "edicion",
]);

export function labelForUseCase(key: string): string {
  return KNOWN_USE_CASES.has(key) ? i18n.t(`compat.useCases.${key}`) : key;
}

/** Nombre largo traducido de un tipo que puede venir como string suelto. */
export function componentTypeLabel(type: ComponentType | string | null | undefined): string {
  if (!type) return i18n.t("compat.types.fallback");
  return KNOWN_TYPES.has(type) ? i18n.t(`compat.types.long.${type}`) : type;
}

/** Categoría (para el fallback de imagen) de un tipo que puede ser string. */
export function componentTypeCategory(
  type: ComponentType | string | null | undefined
): string | undefined {
  if (!type) return undefined;
  return COMPONENT_TYPE_CATEGORY[type as ComponentType];
}
