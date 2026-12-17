/**
 * Texto con efecto glitch (dos copias desplazadas en `::before/::after`).
 *
 * El contenido generado por CSS (`attr(data-text)`) entra al arbol de
 * accesibilidad en Chrome y el lector leia el texto TRES veces. Ahora la
 * capa visual es `aria-hidden` y el texto real va en un `sr-only`. Con
 * `prefers-reduced-motion` (o el toggle de /config) las copias se apagan
 * desde el CSS.
 */
export function GlitchText({
  children,
  className = "",
}: {
  children: string;
  className?: string;
}) {
  return (
    <>
      <span aria-hidden className={`glitch ${className}`} data-text={children}>
        {children}
      </span>
      <span className="sr-only">{children}</span>
    </>
  );
}
