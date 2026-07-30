import type { ReactNode } from "react";

type Tone = "cyan" | "magenta" | "green" | "red" | "yellow" | "muted";

const tones: Record<Tone, string> = {
  cyan: "chip",
  magenta: "chip chip-magenta",
  green: "chip chip-green",
  red: "chip chip-red",
  // Ámbar: avisos de holgura del motor de compatibilidad (entra, pero justo).
  yellow: "chip chip-yellow",
  muted: "chip chip-muted",
};

export function Chip({
  tone = "cyan",
  children,
  className = "",
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return <span className={`${tones[tone]} ${className}`}>{children}</span>;
}
