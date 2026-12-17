import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { api, isCanceledError } from "./api";
import {
  DEFAULT_LANGUAGE,
  SUPPORTED_LANGUAGES,
  normalizeLanguage,
  setActiveLanguage,
} from "./locale";
import type { LanguageCode } from "./locale";

export { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES, normalizeLanguage };
export type { LanguageCode };

/**
 * i18n en dos capas:
 *
 * 1. **Recursos locales** (`src/locales/{es,en,pt}/*.json`): cada archivo es una
 *    seccion (`cart.json` ⇒ claves `cart.*`). El espanol va en el bundle inicial
 *    (es el fallback); ingles y portugues se bajan como chunk al elegirlos.
 * 2. **Capa remota** (`GET /api/i18n/translations/{lang}`, tabla `Translations`):
 *    se aplica encima y pisa las claves que traiga, asi un admin puede
 *    corregir un texto sin redeployar el front.
 *
 * `npm run check:i18n` (y el test de Vitest) fallan si a un idioma le falta una
 * clave que tienen los otros.
 */

const STORAGE_KEY = "ventagamer.lang";

export type Dict = { [key: string]: string | Dict };

const esModules = import.meta.glob<Dict>("../locales/es/*.json", {
  eager: true,
  import: "default",
});
const lazyModules = import.meta.glob<Dict>(["../locales/en/*.json", "../locales/pt/*.json"], {
  import: "default",
});

/** Nombre de cada idioma en su propio idioma (endonimo), para el selector. */
export const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  es: "Español",
  en: "English",
  pt: "Português",
};

/**
 * `{ "../locales/es/cart.json": {...} }` ⇒ `{ cart: {...} }`.
 * Un archivo que empieza con `_` (ej. `_shell.json`) agrupa varias secciones
 * chicas: sus claves de primer nivel van directo a la raiz.
 */
export function bundleFrom(modules: Record<string, Dict>): Dict {
  const bundle: Dict = {};
  for (const [path, dict] of Object.entries(modules)) {
    const section = path.split("/").pop()!.replace(/\.json$/, "");
    if (section.startsWith("_")) Object.assign(bundle, dict);
    else bundle[section] = dict;
  }
  return bundle;
}

function isBranch(root: Dict | undefined, path: string[]): boolean {
  let node: string | Dict | undefined = root;
  for (const part of path) {
    if (!node || typeof node !== "object") return false;
    node = node[part];
  }
  return !!node && typeof node === "object";
}

/**
 * `{ "nav.cart": "Carrito" }` ⇒ `{ nav: { cart: "Carrito" } }`.
 * Si la clave remota cae sobre una RAMA del bundle local (ej. `cart` entero)
 * se descarta: pisarla con un string borraria todas las hojas de abajo.
 */
export function unflatten(flat: Record<string, unknown>, local?: Dict): Dict {
  const out: Dict = {};
  for (const [key, value] of Object.entries(flat)) {
    if (typeof value !== "string" || !key.trim()) continue;
    const parts = key.split(".");
    if (isBranch(local, parts)) continue;
    let node: Dict = out;
    parts.forEach((part, index) => {
      if (index === parts.length - 1) {
        if (typeof node[part] !== "object") node[part] = value;
        return;
      }
      if (typeof node[part] !== "object") node[part] = {};
      node = node[part] as Dict;
    });
  }
  return out;
}

function readStoredLanguage(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function storeLanguage(code: LanguageCode): void {
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* modo privado / storage bloqueado: el idioma vale para esta sesion */
  }
}

/** Idioma guardado; si no hay, el del navegador; si no se soporta, espanol. */
export function initialLanguage(): LanguageCode {
  const stored = readStoredLanguage();
  if (stored) return normalizeLanguage(stored);
  if (typeof navigator !== "undefined") {
    const candidates = navigator.languages?.length ? navigator.languages : [navigator.language];
    for (const candidate of candidates) {
      const short = (candidate ?? "").slice(0, 2).toLowerCase();
      if ((SUPPORTED_LANGUAGES as readonly string[]).includes(short)) return short as LanguageCode;
    }
  }
  return DEFAULT_LANGUAGE;
}

/** `<html lang>` + locale de `Intl`: los lectores de pantalla pronuncian segun `lang`. */
function applyDocumentLanguage(code: string): void {
  const language = normalizeLanguage(code);
  setActiveLanguage(language);
  if (typeof document !== "undefined") {
    document.documentElement.lang = language;
    document.documentElement.dir = "ltr";
  }
}

i18n.on("languageChanged", applyDocumentLanguage);

void i18n.use(initReactI18next).init({
  resources: { es: { translation: bundleFrom(esModules) } },
  lng: DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: [...SUPPORTED_LANGUAGES],
  interpolation: { escapeValue: false },
  returnNull: false,
  initAsync: false,
  react: {
    useSuspense: false,
    // La capa remota llega despues del primer render: sin esto la UI no se
    // re-renderiza cuando aterriza.
    bindI18n: "languageChanged loaded",
    bindI18nStore: "added",
  },
});
applyDocumentLanguage(i18n.language);

const localLoaded = new Set<LanguageCode>([DEFAULT_LANGUAGE]);
const remoteLoaded = new Set<LanguageCode>();

async function ensureLocalBundle(code: LanguageCode): Promise<void> {
  if (localLoaded.has(code)) return;
  const entries = Object.entries(lazyModules).filter(([path]) =>
    path.includes(`/locales/${code}/`)
  );
  const loaded = await Promise.all(
    entries.map(async ([path, load]) => [path, await load()] as const)
  );
  i18n.addResourceBundle(code, "translation", bundleFrom(Object.fromEntries(loaded)), true, true);
  localLoaded.add(code);
}

async function applyRemoteLayer(code: LanguageCode, signal: AbortSignal): Promise<void> {
  if (remoteLoaded.has(code)) return;
  const { data } = await api.get<Record<string, unknown>>(`/i18n/translations/${code}`, {
    signal,
    skipAuthRefresh: true,
  });
  const local = i18n.getResourceBundle(code, "translation") as Dict | undefined;
  i18n.addResourceBundle(code, "translation", unflatten(data ?? {}, local), true, true);
  remoteLoaded.add(code);
}

/* ------------------------------------------------------------------ *
 * Bug B6: race out-of-order al cambiar de idioma. Cada llamada lleva un
 * ticket incremental: solo el ultimo idioma elegido se aplica, y la capa
 * remota del anterior se aborta.
 * ------------------------------------------------------------------ */

let latestRequestId = 0;
let inflight: AbortController | null = null;

/**
 * Carga (si hace falta) y aplica un idioma. Espera solo el bundle local; la
 * capa remota se aplica en segundo plano.
 * Devuelve `true` si este llamado fue el que efectivamente quedo aplicado.
 */
export async function loadLanguage(input: string): Promise<boolean> {
  const code = normalizeLanguage(input);
  const requestId = ++latestRequestId;

  inflight?.abort();
  const controller = new AbortController();
  inflight = controller;

  try {
    await ensureLocalBundle(code);
  } catch (err) {
    // Sin chunk (offline sin cache): i18next cae al espanol.
    console.error("[i18n] no se pudo cargar el idioma", code, err);
  }
  if (requestId !== latestRequestId) return false;

  await i18n.changeLanguage(code);
  if (requestId !== latestRequestId) return false;
  storeLanguage(code);

  applyRemoteLayer(code, controller.signal)
    .catch((err) => {
      if (!isCanceledError(err)) console.warn("[i18n] capa remota no disponible", code);
    })
    .finally(() => {
      if (inflight === controller) inflight = null;
    });

  return true;
}

export default i18n;
