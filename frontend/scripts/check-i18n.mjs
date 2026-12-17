#!/usr/bin/env node
/**
 * Chequeo de completitud de i18n (lo corre `npm run check:i18n` y el CI).
 *
 * Falla si:
 *  1. a un idioma le falta (o le sobra) una clave respecto del espanol;
 *  2. una traduccion no tiene las mismas variables `{{x}}` que el espanol;
 *  3. el codigo usa `t("clave.literal")` y esa clave no existe en espanol.
 *
 * Las claves dinamicas (`t(\`a.${b}\`)`) no se pueden verificar estaticamente.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const localesDir = join(root, "src", "locales");
const BASE = "es";

function flatten(obj, prefix = "", out = {}) {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") flatten(value, path, out);
    else out[path] = String(value);
  }
  return out;
}

function loadLanguage(lang) {
  const dir = join(localesDir, lang);
  const out = {};
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
    const section = file.replace(/\.json$/, "");
    const data = JSON.parse(readFileSync(join(dir, file), "utf8"));
    // `_shell.json` y similares agrupan varias secciones en la raiz (ver lib/i18n.ts).
    flatten(data, section.startsWith("_") ? "" : section, out);
  }
  return out;
}

const variables = (text) => [...text.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]).sort().join(",");

const languages = readdirSync(localesDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const dicts = Object.fromEntries(languages.map((l) => [l, loadLanguage(l)]));
const base = dicts[BASE];
const problems = [];

/** Con sufijos de plural (`_one`, `_other`...) la base puede tener menos formas que otro idioma. */
const pluralBase = (key) => key.replace(/_(zero|one|two|few|many|other)$/, "");

for (const lang of languages.filter((l) => l !== BASE)) {
  const dict = dicts[lang];
  const baseKeys = new Set(Object.keys(base).map(pluralBase));
  const langKeys = new Set(Object.keys(dict).map(pluralBase));
  for (const key of baseKeys) if (!langKeys.has(key)) problems.push(`[${lang}] falta la clave ${key}`);
  for (const key of langKeys) if (!baseKeys.has(key)) problems.push(`[${lang}] sobra la clave ${key} (no existe en ${BASE})`);
  for (const [key, text] of Object.entries(dict)) {
    const baseText = base[key] ?? base[`${pluralBase(key)}_other`] ?? base[pluralBase(key)];
    if (baseText !== undefined && variables(baseText) !== variables(text)) {
      problems.push(`[${lang}] ${key}: variables {{…}} distintas a ${BASE} (${variables(baseText) || "ninguna"} vs ${variables(text) || "ninguna"})`);
    }
  }
}

// 3. claves literales usadas en el codigo
const srcDir = join(root, "src");
const baseKeys = new Set(Object.keys(base).flatMap((k) => [k, pluralBase(k)]));
const keyPattern = /(?:\bt|i18n\.t)\(\s*["']([A-Za-z0-9_.-]+)["']/g;

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "locales" && entry.name !== "__tests__") walk(full);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
      const source = readFileSync(full, "utf8");
      for (const match of source.matchAll(keyPattern)) {
        const key = match[1];
        if (!key.includes(".")) continue; // t("x") suelto: no es una clave nuestra
        if (!baseKeys.has(key)) problems.push(`${relative(root, full)}: la clave "${key}" no existe en ${BASE}`);
      }
    }
  }
}
walk(srcDir);

if (problems.length > 0) {
  console.error(`i18n: ${problems.length} problema(s)\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`i18n OK · ${Object.keys(base).length} claves × ${languages.length} idiomas (${languages.join(", ")})`);
