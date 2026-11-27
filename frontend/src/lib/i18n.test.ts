import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Dict } from "./i18n";
import { bundleFrom } from "./i18n";

const modules = {
  es: import.meta.glob<Dict>("../locales/es/*.json", { eager: true, import: "default" }),
  en: import.meta.glob<Dict>("../locales/en/*.json", { eager: true, import: "default" }),
  pt: import.meta.glob<Dict>("../locales/pt/*.json", { eager: true, import: "default" }),
};

/** Claves hoja, con los sufijos de plural (`_one`, `_other`...) normalizados. */
function leafKeys(dict: Dict, prefix = ""): string[] {
  return Object.entries(dict).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [path.replace(/_(zero|one|two|few|many|other)$/, "")] : leafKeys(value, path);
  });
}

describe("i18n (B5)", () => {
  const keys = Object.fromEntries(
    Object.entries(modules).map(([lang, mods]) => [lang, new Set(leafKeys(bundleFrom(mods)))])
  ) as Record<"es" | "en" | "pt", Set<string>>;

  it.each(["en", "pt"] as const)("%s tiene exactamente las mismas claves que es", (lang) => {
    const missing = [...keys.es].filter((k) => !keys[lang].has(k));
    const extra = [...keys[lang]].filter((k) => !keys.es.has(k));
    expect({ missing, extra }).toEqual({ missing: [], extra: [] });
  });

  it("ningun texto quedo vacio", () => {
    for (const [lang, mods] of Object.entries(modules)) {
      const empty = leafEntries(bundleFrom(mods)).filter(([, v]) => v.trim() === "");
      expect(empty, lang).toEqual([]);
    }
  });

  it("todas las claves usadas en el codigo existen (scripts/check-i18n.mjs)", () => {
    const script = resolve(__dirname, "../../scripts/check-i18n.mjs");
    // Sale con codigo != 0 (y tira) si falta alguna clave.
    expect(() => execFileSync(process.execPath, [script], { cwd: resolve(__dirname, "../.."), stdio: "pipe" })).not.toThrow();
  });
});

function leafEntries(dict: Dict, prefix = ""): [string, string][] {
  return Object.entries(dict).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [[path, value] as [string, string]] : leafEntries(value, path);
  });
}
