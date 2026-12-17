import { newIdempotencyKey } from "../../lib/api";
import type { Cart } from "./cart.types";

/**
 * Idempotency-Key del checkout.
 *
 * Una key identifica UN intento de compra de UN carrito concreto:
 * - se genera la primera vez que se confirma ese carrito;
 * - si la request falla por red / 5xx / `checkout_en_curso`, el reintento
 *   del MISMO carrito reutiliza la key (aunque se recargue la pestana: se
 *   guarda en sessionStorage), asi el backend devuelve la orden ya creada
 *   en vez de cobrar dos veces;
 * - si el carrito cambia, o el backend rechazo la compra de forma definitiva
 *   (stock, producto dado de baja...), la key se descarta.
 */

const STORAGE_KEY = "ventagamer.checkout-attempt";

type Attempt = { userId: number; signature: string; key: string };

/** Firma del carrito: producto + cantidad + precio, independiente del orden. */
export function cartSignature(cart: Pick<Cart, "items">): string {
  return cart.items
    .map((i) => `${i.productId}x${i.quantity}@${i.unitPrice}`)
    .sort()
    .join("|");
}

function read(): Attempt | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Attempt>;
    return typeof parsed.key === "string" &&
      typeof parsed.signature === "string" &&
      typeof parsed.userId === "number"
      ? (parsed as Attempt)
      : null;
  } catch {
    return null;
  }
}

function write(attempt: Attempt | null): void {
  try {
    if (attempt) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(attempt));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage bloqueado: la key vive solo en memoria del intento */
  }
}

/** Key para confirmar este carrito: la del intento anterior si es el mismo carrito. */
export function idempotencyKeyFor(userId: number, cart: Pick<Cart, "items">): string {
  const signature = cartSignature(cart);
  const previous = read();
  if (previous && previous.userId === userId && previous.signature === signature) {
    return previous.key;
  }
  const key = newIdempotencyKey();
  write({ userId, signature, key });
  return key;
}

/** Errores despues de los cuales conviene reintentar con la MISMA key. */
export function isRetryableCheckoutError(status: number, code: string | null): boolean {
  if (status === 0 || status >= 500 || status === 408 || status === 429) return true;
  return code === "checkout_en_curso";
}

/** Compra confirmada o rechazada de forma definitiva: el proximo intento usa key nueva. */
export function clearCheckoutAttempt(): void {
  write(null);
}
