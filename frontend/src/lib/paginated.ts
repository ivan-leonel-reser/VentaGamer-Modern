/**
 * Forma generica de las respuestas paginadas del backend.
 * (mismo shape que `Paginated<T>` de features/products/product.types.ts;
 *  este es el canonico para las features nuevas)
 */
export type Paginated<T> = {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};

/** Placeholder vacio, util como `placeholderData` o fallback de render. */
export function emptyPage<T>(pageSize = 20): Paginated<T> {
  return { items: [], page: 1, pageSize, totalItems: 0, totalPages: 0 };
}

/** Clampea un numero de pagina al rango valido. */
export function clampPage(page: number, totalPages: number): number {
  if (!Number.isFinite(page) || page < 1) return 1;
  if (totalPages > 0 && page > totalPages) return totalPages;
  return Math.trunc(page);
}
