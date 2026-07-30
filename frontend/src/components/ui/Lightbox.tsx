import { useId, useRef, useState } from "react";
import { useDialogA11y } from "./Modal";

type Props = {
  open: boolean;
  src: string | null;
  alt?: string;
  caption?: string;
  onClose: () => void;
};

const FALLBACK_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0a0d18"/>
        <stop offset="100%" stop-color="#141a2e"/>
      </linearGradient>
      <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
        <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#1f2942" stroke-width="1"/>
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <rect width="100%" height="100%" fill="url(#grid)"/>
    <g transform="translate(400 280)" text-anchor="middle" font-family="Orbitron, monospace" fill="#00f0ff">
      <text font-size="80" font-weight="800" letter-spacing="8">VG</text>
      <text y="60" font-size="22" fill="#8a96c5" letter-spacing="6">// IMG_NOT_FOUND</text>
    </g>
  </svg>`
)}`;

export function Lightbox({ open, src, alt, caption, onClose }: Props) {
  // Guardamos QUE src fallo (en vez de un boolean + efecto de reset):
  // al cambiar de imagen el estado deja de aplicar solo.
  const [erroredSrc, setErroredSrc] = useState<string | null>(null);
  const errored = src !== null && erroredSrc === src;

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = `lightbox-title-${useId()}`;

  useDialogA11y(open && !!src, onClose, dialogRef, closeRef);

  if (!open || !src) return null;

  const label = caption ?? alt ?? "Vista ampliada de la imagen";

  return (
    <div
      className="fixed inset-0 z-[60] bg-ink-900/95 backdrop-blur-md flex items-center justify-center p-4 cursor-zoom-out animate-rise"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative max-w-[92vw] max-h-[88vh] panel corners panel-glow outline-none cursor-default"
        style={{ padding: 0 }}
      >
        <span id={titleId} className="sr-only">
          {label}
        </span>

        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="absolute -top-9 right-0 font-mono text-xs uppercase tracking-widest2 text-fg-muted hover:text-neon-cyan z-10"
          aria-label="Cerrar vista ampliada"
        >
          [ESC] ✕
        </button>

        <div
          aria-hidden
          className="absolute -top-3 left-4 font-mono text-[0.6rem] uppercase tracking-widest2 text-neon-cyan bg-ink-900 px-2 py-0.5 z-10"
        >
          ZOOM_VIEW · 1.00x
        </div>
        <img
          src={errored ? FALLBACK_SVG : src}
          alt={alt ?? ""}
          onError={() => setErroredSrc(src)}
          className="block max-w-[92vw] max-h-[80vh] w-auto h-auto object-contain"
        />
        {caption && (
          <div className="px-4 py-3 border-t border-line bg-ink-900/60">
            <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-dim">
              CAPTION
            </div>
            <div className="font-display font-semibold text-neon-cyan">{caption}</div>
          </div>
        )}
      </div>
    </div>
  );
}
