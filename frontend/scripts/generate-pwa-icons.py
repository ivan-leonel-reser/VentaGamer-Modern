#!/usr/bin/env python3
"""
Genera los iconos de la PWA (diseno propio, sin logos de terceros).

El dibujo es geometrico — marco con esquinas cortadas (el mismo recorte del
logo del header) + una "V" cyan y una "G" magenta hechas con trazos — para no
depender de ninguna fuente instalada. Se define en una grilla de 64x64 y se
escala a cada tamano. Tambien escribe `public/favicon.svg` con la misma
geometria, asi el favicon y los PNG no se desincronizan.

Uso (desde frontend/):  python3 -I scripts/generate-pwa-icons.py
Requiere Pillow.
"""
from pathlib import Path

from PIL import Image, ImageDraw

PUBLIC = Path(__file__).resolve().parent.parent / "public"

BG = (5, 6, 10, 255)  # --bg-deep
CYAN = (0, 240, 255, 255)
MAGENTA = (255, 45, 149, 255)

# Geometria en la grilla 64x64.
FRAME = [(12.8, 2), (62, 2), (62, 51.2), (51.2, 62), (2, 62), (2, 12.8)]
V = [(13, 20), (21.5, 44), (30, 20)]
G = [(51, 21.5), (36.5, 21.5), (36.5, 43.5), (51, 43.5), (51, 33.5), (44, 33.5)]
FRAME_W = 3.2
STROKE_W = 5.4


def draw_icon(size: int, content_scale: float = 1.0, full_bleed: bool = False) -> Image.Image:
    """`content_scale` < 1 achica el dibujo (zona segura de los iconos maskable)."""
    ss = 4  # supersampling para bordes suaves
    canvas = size * ss
    img = Image.new("RGBA", (canvas, canvas), BG if full_bleed else (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    unit = canvas / 64 * content_scale
    offset = (canvas - 64 * unit) / 2

    def pt(p):
        return (offset + p[0] * unit, offset + p[1] * unit)

    frame = [pt(p) for p in FRAME]
    draw.polygon(
        frame,
        fill=None if full_bleed else BG,
        outline=CYAN,
        width=max(1, round(FRAME_W * unit)),
    )
    draw.line([pt(p) for p in V], fill=CYAN, width=round(STROKE_W * unit), joint="curve")
    draw.line([pt(p) for p in G], fill=MAGENTA, width=round(STROKE_W * unit), joint="curve")

    return img.resize((size, size), Image.Resampling.LANCZOS)


def svg() -> str:
    def poly(points):
        return " ".join(f"{x:g},{y:g}" for x, y in points)

    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" role="img" aria-label="VentaGamer">
  <polygon points="{poly(FRAME)}" fill="#05060a" stroke="#00f0ff" stroke-width="{FRAME_W}" stroke-linejoin="round"/>
  <polyline points="{poly(V)}" fill="none" stroke="#00f0ff" stroke-width="{STROKE_W}" stroke-linejoin="round"/>
  <polyline points="{poly(G)}" fill="none" stroke="#ff2d95" stroke-width="{STROKE_W}" stroke-linejoin="round"/>
</svg>
"""


def main() -> None:
    PUBLIC.mkdir(exist_ok=True)
    outputs = {
        "pwa-64x64.png": draw_icon(64),
        "pwa-192x192.png": draw_icon(192),
        "pwa-512x512.png": draw_icon(512),
        # Maskable: el SO recorta con cualquier forma; el contenido va dentro
        # del 80% central (circulo de zona segura) y el fondo cubre todo.
        "maskable-icon-512x512.png": draw_icon(512, content_scale=0.62, full_bleed=True),
        "apple-touch-icon-180x180.png": draw_icon(180, content_scale=0.78, full_bleed=True),
    }
    for name, image in outputs.items():
        image.save(PUBLIC / name, optimize=True)
        print("escrito", name)
    (PUBLIC / "favicon.svg").write_text(svg(), encoding="utf-8")
    print("escrito favicon.svg")


if __name__ == "__main__":
    main()
