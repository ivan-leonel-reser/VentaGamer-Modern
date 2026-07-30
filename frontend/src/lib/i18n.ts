import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { api, isCanceledError } from "./api";

const STORAGE_KEY = "ventagamer.lang";

export const DEFAULT_LANGUAGE = "es";

export function getStoredLanguage(): string {
  return localStorage.getItem(STORAGE_KEY) ?? DEFAULT_LANGUAGE;
}

i18n.use(initReactI18next).init({
  fallbackLng: DEFAULT_LANGUAGE,
  lng: getStoredLanguage(),
  resources: {},
  interpolation: { escapeValue: false },
  returnNull: false,
});

/* ------------------------------------------------------------------ *
 * Bug B6: race out-of-order al cambiar de idioma.
 *
 * Si el usuario tocaba ES → EN → PT rapido, ganaba el fetch que
 * resolvia ultimo, no el idioma elegido ultimo. Ahora cada llamada lleva
 * un ticket incremental: solo el ultimo aplica el cambio, y el fetch
 * anterior se aborta.
 * ------------------------------------------------------------------ */

let latestRequestId = 0;
let inflight: AbortController | null = null;

async function applyLanguage(code: string, requestId: number): Promise<boolean> {
  if (requestId !== latestRequestId) return false;
  await i18n.changeLanguage(code);
  if (requestId !== latestRequestId) return false; // otro idioma gano mientras tanto
  localStorage.setItem(STORAGE_KEY, code);
  return true;
}

/**
 * Carga (si hace falta) y aplica un idioma.
 * Devuelve `true` si este llamado fue el que efectivamente quedo aplicado.
 */
export async function loadLanguage(code: string): Promise<boolean> {
  const requestId = ++latestRequestId;

  inflight?.abort();
  inflight = null;

  if (i18n.hasResourceBundle(code, "translation")) {
    return applyLanguage(code, requestId);
  }

  const controller = new AbortController();
  inflight = controller;

  try {
    const { data } = await api.get<Record<string, string>>(
      `/i18n/translations/${code}`,
      { signal: controller.signal }
    );
    if (requestId !== latestRequestId) return false;
    i18n.addResourceBundle(code, "translation", data, true, true);
    return await applyLanguage(code, requestId);
  } catch (err) {
    if (isCanceledError(err) || requestId !== latestRequestId) return false;
    console.error("No se pudo cargar idioma", code, err);
    // Aun sin bundle cambiamos el idioma: i18next cae a los defaultValue.
    return applyLanguage(code, requestId);
  } finally {
    if (inflight === controller) inflight = null;
  }
}

export type LanguageOption = { code: string; name: string };

export async function fetchLanguages(): Promise<LanguageOption[]> {
  const { data } = await api.get<LanguageOption[]>("/i18n/languages");
  return data;
}

export default i18n;
