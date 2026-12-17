import { useState } from "react";
import { productImage, safeImageUrl } from "../../lib/productImage";

type Props = {
  imageUrl?: string | null;
  category?: string | null;
  alt?: string;
  className?: string;
  loading?: "lazy" | "eager";
};

// SVG inline placeholder — siempre carga, no depende de red.
function svgPlaceholder(label: string): string {
  const safe = label
    .toUpperCase()
    .slice(0, 14)
    .replace(/[<>&"']/g, "");
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 450">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0a0d18"/>
      <stop offset="100%" stop-color="#141a2e"/>
    </linearGradient>
    <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
      <path d="M 32 0 L 0 0 0 32" fill="none" stroke="#1f2942" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  <rect width="100%" height="100%" fill="url(#grid)"/>
  <g transform="translate(300 210)" text-anchor="middle" font-family="Orbitron, monospace" fill="#00f0ff">
    <text font-size="48" font-weight="800" letter-spacing="6" filter="drop-shadow(0 0 12px #00f0ff)">VG</text>
    <text y="60" font-size="18" fill="#8a96c5" letter-spacing="6">${safe}</text>
  </g>
</svg>`.trim();
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function ProductImage({
  imageUrl,
  category,
  alt = "",
  className = "",
  loading = "lazy",
}: Props) {
  // Cascada: URL propia -> fallback de categoria -> SVG inline.
  const sources = Array.from(
    new Set(
      [safeImageUrl(imageUrl), productImage(null, category), svgPlaceholder(category ?? "GEAR")].filter(
        (s): s is string => !!s
      )
    )
  );

  // El indice que fallo se guarda junto a la "firma" de las fuentes: si
  // cambia la imagen (edit en admin) el estado viejo deja de aplicar solo,
  // sin un efecto que haga setState (lint react-hooks/set-state-in-effect).
  const signature = sources.join("|");
  const [failure, setFailure] = useState<{ signature: string; index: number }>({
    signature,
    index: 0,
  });
  const index = failure.signature === signature ? failure.index : 0;
  const src = sources[index] ?? sources[sources.length - 1];

  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      decoding="async"
      className={className}
      onError={() => {
        if (index < sources.length - 1) setFailure({ signature, index: index + 1 });
      }}
    />
  );
}
