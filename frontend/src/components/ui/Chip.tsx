import type { HTMLAttributes, ReactNode } from "react";

type Tone = "cyan" | "magenta" | "green" | "red" | "yellow" | "muted";

const tones: Record<Tone, string> = {
  cyan: "chip",
  magenta: "chip chip-magenta",
  green: "chip chip-green",
  red: "chip chip-red",
  // Ambar: avisos de holgura del motor de compatibilidad (entra, pero justo).
  yellow: "chip chip-yellow",
  muted: "chip chip-muted",
};

type Props = Omit<HTMLAttributes<HTMLSpanElement>, "className" | "children"> & {
  tone?: Tone;
  children: ReactNode;
  className?: string;
};

export function Chip({ tone = "cyan", children, className = "", ...rest }: Props) {
  return (
    <span {...rest} className={`${tones[tone]} ${className}`}>
      {children}
    </span>
  );
}
