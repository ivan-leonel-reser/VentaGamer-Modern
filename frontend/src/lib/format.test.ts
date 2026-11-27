import { afterEach, describe, expect, it } from "vitest";
import { formatNumber, formatPrice, parseApiDate } from "./format";
import { setActiveLanguage } from "./locale";

afterEach(() => setActiveLanguage("es"));

/** Intl usa espacios duros (U+00A0 / U+202F): los normalizamos para comparar. */
const NBSP = new RegExp(`[${String.fromCharCode(0xa0)}${String.fromCharCode(0x202f)}]`, "g");
const plain = (text: string) => text.replace(NBSP, " ");

describe("formatPrice (B7: USD con el idioma activo)", () => {
  it("en ingles usa el formato de EE. UU.", () => {
    setActiveLanguage("en");
    expect(formatPrice(1234.5)).toBe("$1,234.50");
  });

  it("en espanol separa miles con punto y aclara que son dolares", () => {
    setActiveLanguage("es");
    const text = plain(formatPrice(1234.5));
    expect(text).toContain("1.234,50");
    expect(text).toMatch(/US\$|USD/);
  });

  it("en portugues tambien es USD", () => {
    setActiveLanguage("pt");
    expect(plain(formatPrice(10))).toMatch(/US\$ ?10,00/);
  });

  it("valores faltantes devuelven el fallback", () => {
    expect(formatPrice(null)).toBe("—");
    expect(formatPrice(Number.NaN, { fallback: "n/d" })).toBe("n/d");
    expect(formatNumber(undefined)).toBe("—");
  });

  it("sin moneda deja dos decimales", () => {
    setActiveLanguage("en");
    expect(formatPrice(3, { currency: false })).toBe("3.00");
  });
});

describe("parseApiDate", () => {
  it("asume UTC cuando el backend no manda la Z", () => {
    expect(parseApiDate("2026-11-27T12:00:00")?.toISOString()).toBe("2026-11-27T12:00:00.000Z");
    expect(parseApiDate("2026-11-27T12:00:00Z")?.toISOString()).toBe("2026-11-27T12:00:00.000Z");
  });

  it("valores invalidos devuelven null", () => {
    expect(parseApiDate("no-es-fecha")).toBeNull();
    expect(parseApiDate(null)).toBeNull();
  });
});
