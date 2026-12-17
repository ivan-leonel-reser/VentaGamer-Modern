import { describe, expect, it } from "vitest";
import { categoryFallbackImage, productImage, safeImageUrl } from "./productImage";

describe("safeImageUrl", () => {
  it.each([
    "https://images.unsplash.com/photo-1562976540-1502c2145186?w=800&q=80",
    "https://cdn.test/mi%20foto%2Fgrande.png?a=1&b=%C3%B1#x",
    "http://localhost:9000/foto.jpg",
    "data:image/png;base64,iVBORw0KGgo=",
  ])("deja igual %s", (url) => {
    expect(safeImageUrl(`  ${url} `)).toBe(url);
  });

  it("resuelve rutas propias y codifica espacios", () => {
    expect(safeImageUrl("/img/mi foto.png")).toBe(`${window.location.origin}/img/mi%20foto.png`);
  });

  it.each(["javascript:alert(1)", " JaVaScRiPt:alert(1)", "file:///etc/passwd", "data:text/html,<b>x</b>", "https://", "", "  ", null, undefined])(
    "descarta %s",
    (url) => {
      expect(safeImageUrl(url)).toBeNull();
    }
  );
});

describe("productImage", () => {
  it("con una URL invalida usa la imagen de la categoria", () => {
    expect(productImage("javascript:alert(1)", "Memorias RAM")).toBe(categoryFallbackImage("ram"));
  });
});
