/**
 * Helpers de formato compartidos (precios, fechas, tamanos).
 *
 * - `formatPrice` reemplaza los `$${n.toFixed(2)}` repartidos por 8+ lugares.
 * - `parseApiDate` arregla el bug M6: el backend serializa `datetime2` sin
 *   offset (`"2026-07-30T14:00:00"`), asi que `new Date(...)` lo interpreta
 *   como hora LOCAL y las fechas quedan corridas. Si el string no trae
 *   offset le agregamos `Z`; si ya lo trae (backend arreglado) se respeta.
 */

const LOCALE = "es-AR";

const priceFormatter = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const integerFormatter = new Intl.NumberFormat(LOCALE, {
  maximumFractionDigits: 0,
});

/** Simbolo de moneda que usa la UI (el proyecto muestra `$` a secas). */
export const CURRENCY_SYMBOL = "$";

export type FormatPriceOptions = {
  /** Simbolo a anteponer. Default `$`. Pasar `""` para solo el numero. */
  symbol?: string;
  /** Texto a devolver si el valor es null/undefined/NaN. Default `—`. */
  fallback?: string;
};

/** `1234.5` → `"$1.234,50"` */
export function formatPrice(
  value: number | null | undefined,
  options: FormatPriceOptions = {}
): string {
  const { symbol = CURRENCY_SYMBOL, fallback = "—" } = options;
  if (value === null || value === undefined || Number.isNaN(value)) return fallback;
  return `${symbol}${priceFormatter.format(value)}`;
}

/** Version con `Intl` currency real (ej. `formatCurrency(10, "USD")`). */
export function formatCurrency(
  value: number | null | undefined,
  currency: "ARS" | "USD" = "ARS",
  fallback = "—"
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return fallback;
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
  }).format(value);
}

/** `1234` → `"1.234"` */
export function formatNumber(value: number | null | undefined, fallback = "—"): string {
  if (value === null || value === undefined || Number.isNaN(value)) return fallback;
  return integerFormatter.format(value);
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

const dateTimeFormatter = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: "short",
  timeStyle: "medium",
});
const dateFormatter = new Intl.DateTimeFormat(LOCALE, { dateStyle: "short" });
const timeFormatter = new Intl.DateTimeFormat(LOCALE, { timeStyle: "medium" });

/** Fecha + hora en la zona horaria del navegador. */
export function formatDateTime(
  value: string | number | Date | null | undefined,
  fallback = "—"
): string {
  const date = parseApiDate(value);
  return date ? dateTimeFormatter.format(date) : fallback;
}

/** Solo fecha, zona local. */
export function formatDate(
  value: string | number | Date | null | undefined,
  fallback = "—"
): string {
  const date = parseApiDate(value);
  return date ? dateFormatter.format(date) : fallback;
}

/** Solo hora, zona local. */
export function formatTime(
  value: string | number | Date | null | undefined,
  fallback = "—"
): string {
  const date = parseApiDate(value);
  return date ? timeFormatter.format(date) : fallback;
}

/**
 * Timestamp UTC canonico `YYYY-MM-DD HH:mm:ss` (para columnas rotuladas "UTC",
 * ej. la bitacora). Nunca aplica el offset local.
 */
export function formatUtcStamp(
  value: string | number | Date | null | undefined,
  fallback = "—"
): string {
  const date = parseApiDate(value);
  if (!date) return fallback;
  return date.toISOString().slice(0, 19).replace("T", " ");
}

/** `YYYY-MM-DD` en UTC — util para `<input type="date">`. */
export function toDateInputValue(
  value: string | number | Date | null | undefined
): string {
  const date = parseApiDate(value);
  return date ? date.toISOString().slice(0, 10) : "";
}

/** `1536` → `"1,5 KB"` */
export function formatBytes(bytes: number | null | undefined, fallback = "—"): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return fallback;
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 }).format(value)} ${units[unitIndex]}`;
}

/** Recorta un texto largo agregando ellipsis. */
export function truncate(text: string, max = 80): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
