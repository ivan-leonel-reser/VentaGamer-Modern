/**
 * Helpers de formato compartidos (precios, fechas, tamanos).
 *
 * - Todo sale en el locale del idioma activo (`lib/locale.ts`): antes estaba
 *   clavado en `es-AR` aunque la UI estuviera en ingles.
 * - Los precios del catalogo estan en **dolares** (el seed es USD): se
 *   muestran con `Intl` currency USD, asi `es-AR` dice `US$ 899,99` y no un
 *   `$` que en Argentina se lee como pesos.
 * - `parseApiDate` arregla el bug M6: el backend serializaba `datetime2` sin
 *   offset (`"2026-07-30T14:00:00"`), asi que `new Date(...)` lo interpretaba
 *   como hora LOCAL. Si el string no trae offset le agregamos `Z`; si ya lo
 *   trae se respeta.
 */
import { activeLocale } from "./locale";

/** Moneda de los precios del catalogo. */
export const CURRENCY = "USD";

const cache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();

function numberFormat(key: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const locale = activeLocale();
  const id = `n|${locale}|${key}`;
  let formatter = cache.get(id) as Intl.NumberFormat | undefined;
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, options);
    cache.set(id, formatter);
  }
  return formatter;
}

function dateFormat(key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const locale = activeLocale();
  const id = `d|${locale}|${key}`;
  let formatter = cache.get(id) as Intl.DateTimeFormat | undefined;
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    cache.set(id, formatter);
  }
  return formatter;
}

function isMissing(value: number | null | undefined): value is null | undefined {
  return value === null || value === undefined || Number.isNaN(value);
}

export type FormatPriceOptions = {
  /** Texto a devolver si el valor es null/undefined/NaN. Default `—`. */
  fallback?: string;
  /** `false` ⇒ solo el numero con 2 decimales, sin simbolo de moneda. */
  currency?: boolean;
};

/** `1234.5` → `"US$ 1.234,50"` (es) · `"$1,234.50"` (en) · `"US$ 1.234,50"` (pt) */
export function formatPrice(
  value: number | null | undefined,
  options: FormatPriceOptions = {}
): string {
  const { fallback = "—", currency = true } = options;
  if (isMissing(value)) return fallback;
  return currency
    ? numberFormat("price", { style: "currency", currency: CURRENCY }).format(value)
    : numberFormat("price-plain", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(value);
}

/** `1234` → `"1.234"` */
export function formatNumber(value: number | null | undefined, fallback = "—"): string {
  if (isMissing(value)) return fallback;
  return numberFormat("integer", { maximumFractionDigits: 0 }).format(value);
}

const HAS_OFFSET = /(?:Z|z|[+-]\d{2}:?\d{2})$/;

/**
 * Parsea una fecha venida de la API asumiendo UTC cuando no trae offset.
 * Devuelve `null` si el valor es invalido (nunca tira).
 */
export function parseApiDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number") {
    const fromNumber = new Date(value);
    return Number.isNaN(fromNumber.getTime()) ? null : fromNumber;
  }

  let raw = value.trim();
  if (!raw) return null;
  // "2026-07-30 14:00:00" → "2026-07-30T14:00:00"
  if (raw.includes(" ") && !raw.includes("T")) raw = raw.replace(" ", "T");
  // Sin offset explicito ⇒ el backend lo mando en UTC.
  if (raw.includes("T") && !HAS_OFFSET.test(raw)) raw = `${raw}Z`;

  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Milisegundos epoch de una fecha de la API, o `null`. */
export function apiDateToMs(value: string | number | Date | null | undefined): number | null {
  const date = parseApiDate(value);
  return date ? date.getTime() : null;
}

type DateInput = string | number | Date | null | undefined;

/** Fecha + hora en la zona horaria del navegador. */
export function formatDateTime(value: DateInput, fallback = "—"): string {
  const date = parseApiDate(value);
  return date
    ? dateFormat("datetime", { dateStyle: "short", timeStyle: "medium" }).format(date)
    : fallback;
}

/** Solo fecha, zona local. */
export function formatDate(value: DateInput, fallback = "—"): string {
  const date = parseApiDate(value);
  return date ? dateFormat("date", { dateStyle: "short" }).format(date) : fallback;
}

/** Solo hora, zona local. */
export function formatTime(value: DateInput, fallback = "—"): string {
  const date = parseApiDate(value);
  return date ? dateFormat("time", { timeStyle: "medium" }).format(date) : fallback;
}

/**
 * Timestamp UTC canonico `YYYY-MM-DD HH:mm:ss` (para columnas rotuladas "UTC",
 * ej. la bitacora). Nunca aplica el offset local.
 */
export function formatUtcStamp(value: DateInput, fallback = "—"): string {
  const date = parseApiDate(value);
  if (!date) return fallback;
  return date.toISOString().slice(0, 19).replace("T", " ");
}

/** `YYYY-MM-DD` en UTC — util para `<input type="date">`. */
export function toDateInputValue(value: DateInput): string {
  const date = parseApiDate(value);
  return date ? date.toISOString().slice(0, 10) : "";
}

/** `1536` → `"1,5 KB"` */
export function formatBytes(bytes: number | null | undefined, fallback = "—"): string {
  if (isMissing(bytes)) return fallback;
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${numberFormat("bytes", { maximumFractionDigits: 1 }).format(value)} ${units[unitIndex]}`;
}

/** Recorta un texto largo agregando ellipsis. */
export function truncate(text: string, max = 80): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
