/**
 * Locale BCP-47 activo para `Intl` (precios, fechas, numeros).
 *
 * Vive aparte de `i18n.ts` a proposito: `format.ts` lo usa y el store de auth
 * usa `format.ts`; si `format.ts` importara i18next se armaria el ciclo
 * format → i18n → api → auth.store → format.
 */

export const SUPPORTED_LANGUAGES = ["es", "en", "pt"] as const;
export type LanguageCode = (typeof SUPPORTED_LANGUAGES)[number];
export const DEFAULT_LANGUAGE: LanguageCode = "es";

const LOCALE_BY_LANGUAGE: Record<LanguageCode, string> = {
  es: "es-AR",
  en: "en-US",
  pt: "pt-BR",
};

/** `"pt-BR"` → `"pt"`, `"fr"` → `"es"` (idioma no soportado ⇒ el default). */
export function normalizeLanguage(code: string | null | undefined): LanguageCode {
  const short = (code ?? "").trim().toLowerCase().slice(0, 2);
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(short)
    ? (short as LanguageCode)
    : DEFAULT_LANGUAGE;
}

let activeLanguage: LanguageCode = DEFAULT_LANGUAGE;

export function setActiveLanguage(code: string): void {
  activeLanguage = normalizeLanguage(code);
}

export function activeLanguageCode(): LanguageCode {
  return activeLanguage;
}

/** Locale para `Intl.*` del idioma activo (`es-AR`, `en-US`, `pt-BR`). */
export function activeLocale(): string {
  return LOCALE_BY_LANGUAGE[activeLanguage];
}
