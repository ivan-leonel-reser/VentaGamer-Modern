/** Tope de unidades que acepta el motor (`armado_muy_grande` si se pasa). */
export const MAX_BUILD_UNITS = 40;

/**
 * Carrito → lista de ids para el motor de compatibilidad, repitiendo cada id
 * tantas veces como unidades haya (dos kits de RAM ocupan cuatro slots, dos
 * NVMe dos ranuras M.2). Se corta en `max` para no recibir un 400.
 */
export function expandByQuantity(
  items: ReadonlyArray<{ productId: number; quantity: number; isAvailable?: boolean }>,
  max = MAX_BUILD_UNITS
): number[] {
  const ids: number[] = [];
  for (const item of items) {
    if (item.isAvailable === false) continue;
    const units = Math.max(0, Math.floor(item.quantity));
    for (let i = 0; i < units && ids.length < max; i++) ids.push(item.productId);
    if (ids.length >= max) break;
  }
  return ids;
}
