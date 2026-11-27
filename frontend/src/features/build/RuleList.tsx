import { Chip } from "../../components/ui/Chip";
import type { RuleViolation } from "../compatibility/compatibility.types";

/**
 * Clases literales a proposito: Tailwind escanea el fuente y una
 * interpolacion tipo `border-${color}` no genera CSS.
 */
const RULE_TONE = {
  red: { box: "border-neon-red/50 bg-neon-red/5", text: "text-neon-red" },
  yellow: { box: "border-neon-yellow/50 bg-neon-yellow/5", text: "text-neon-yellow" },
} as const;

/** Violaciones (rojo) o advertencias (ambar) que devuelve el motor. */
export function RuleList({
  rules,
  tone,
  title,
}: {
  rules: RuleViolation[];
  tone: "red" | "yellow";
  title: string;
}) {
  if (rules.length === 0) return null;
  const styles = RULE_TONE[tone];
  return (
    <div role={tone === "red" ? "alert" : undefined} className={`border px-4 py-3 ${styles.box}`}>
      <div className={`font-mono text-[0.7rem] uppercase tracking-widest2 mb-1.5 ${styles.text}`}>{title}</div>
      <ul className="space-y-1.5">
        {rules.map((rule) => (
          <li key={`${rule.code}-${rule.message}`} className="flex items-start gap-2 text-sm">
            <Chip tone={tone}>{rule.code}</Chip>
            <span className={`min-w-0 ${styles.text}`}>{rule.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
