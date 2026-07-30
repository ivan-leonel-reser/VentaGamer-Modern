import { useTranslation } from "react-i18next";
import {
  AUTO_REFRESH_MS,
  THEMES,
  usePreferences,
} from "../features/preferences/preferences.store";
import { useAuthStore } from "../features/auth/auth.store";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { Field } from "../components/ui/Field";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { StatTile } from "../components/ui/StatTile";
import { useToast } from "../components/ui/ToastProvider";

export function ConfigurationPage() {
  // Selectores de grano fino (mejora 4.5) y sin copiar permisos a estado
  // local: si el server revoca el rol, el próximo render ya lo refleja.
  const user = useAuthStore((s) => s.user);
  const { i18n } = useTranslation();
  const toast = useToast();

  /**
   * Mejora 1.10: estos cuatro controles eran `useState` sueltos y el botón
   * "Guardar preferencias" no tenía `onClick`. Ahora viven en el store con
   * `persist`, se aplican al instante sobre `<html>` y se leen desde la
   * bitácora / los pedidos (`autoRefresh`).
   */
  const theme = usePreferences((s) => s.theme);
  const scanlines = usePreferences((s) => s.scanlines);
  const reduceMotion = usePreferences((s) => s.reduceMotion);
  const autoRefresh = usePreferences((s) => s.autoRefresh);
  const setPreference = usePreferences((s) => s.set);
  const resetPreferences = usePreferences((s) => s.reset);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="// CONTROL_PANEL"
        title="Configuración"
        subtitle="Preferencias del jugador y del sistema"
      />

      {/* Sesión */}
      <div className="grid md:grid-cols-3 gap-3">
        <StatTile label="Usuario" value={user?.username ?? "—"} />
        <StatTile label="Rol" value={user?.roleName ?? "—"} tone="magenta" />
        <StatTile
          label="Permisos"
          value={user?.permissions.length ?? 0}
          tone="green"
          hint="claims en el JWT"
        />
      </div>

      {/* Apariencia */}
      <Panel padding="lg" className="space-y-5">
        <div>
          <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan">
            // APPEARANCE
          </div>
          <h2 className="h-display text-2xl">Apariencia</h2>
          <p className="text-fg-muted text-sm">
            Configurá el look del HUD. Se aplica al instante y solo en este
            dispositivo.
          </p>
        </div>

        <Field label="Tema visual">
          <div className="grid grid-cols-3 gap-2">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPreference("theme", t.id)}
                aria-pressed={theme === t.id}
                className={`px-3 py-3 border font-display uppercase text-xs tracking-widest2 transition-all ${
                  theme === t.id
                    ? "border-neon-cyan text-neon-cyan bg-neon-cyan/5 shadow-glow-soft"
                    : "border-line text-fg-muted hover:border-neon-cyan/50"
                }`}
              >
                <span aria-hidden>{t.icon}</span> {t.label}
                <span className="block font-mono text-[0.6rem] normal-case tracking-normal text-fg-muted mt-1">
                  {t.hint}
                </span>
              </button>
            ))}
          </div>
        </Field>

        <ToggleRow
          checked={scanlines}
          onChange={(v) => setPreference("scanlines", v)}
          label="Trama de fondo"
          hint="grilla + scanlines del ambiente"
        />
        <ToggleRow
          checked={reduceMotion}
          onChange={(v) => setPreference("reduceMotion", v)}
          label="Reducir movimiento"
          hint="desactiva glitch, flicker y glow pulse"
        />
        <ToggleRow
          checked={autoRefresh}
          onChange={(v) => setPreference("autoRefresh", v)}
          label="Auto-refresh listas"
          hint={`recarga cada ${AUTO_REFRESH_MS / 1000}s en bitácora y pedidos`}
        />
      </Panel>

      {/* Sistema */}
      <Panel padding="lg" className="space-y-4">
        <div>
          <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-magenta">
            // SYSTEM_INFO
          </div>
          <h2 className="h-display text-2xl">Sistema</h2>
        </div>

        <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 font-mono text-sm">
          <Row k="Backend" v="ASP.NET Core 8 · Clean Arch" />
          <Row k="Frontend" v="React 19 · Vite · Tailwind 3" />
          <Row k="Auth" v="JWT · PBKDF2 · 30 min" />
          <Row k="Idioma" v={i18n.language.toUpperCase()} />
          <Row k="Rate limit" v="ON" tone="green" />
          <Row k="Integridad" v="HMAC-SHA256" tone="cyan" />
          <Row k="i18n" v="i18next · runtime DB" />
          <Row k="Build" v="0xVG-2026" tone="magenta" />
        </dl>
      </Panel>

      {/* Persistencia */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <div className="font-mono text-xs text-fg-muted">
          [info] Las preferencias se guardan solas en este dispositivo
          (localStorage). La config a nivel servidor solo cambia desde
          ConfiguracionSistema.
        </div>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              resetPreferences();
              toast.info("Preferencias restauradas a los valores por defecto");
            }}
          >
            Restaurar
          </Button>
        </div>
      </div>
    </div>
  );
}

function ToggleRow({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3 border border-line hover:border-neon-cyan/50 transition-colors">
      <div>
        <div className="font-display font-semibold">{label}</div>
        {hint && (
          <div className="font-mono text-[0.7rem] uppercase tracking-widest2 text-fg-muted">
            {hint}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={`relative w-12 h-6 border transition-colors shrink-0 ${
          checked ? "border-neon-cyan bg-neon-cyan/15" : "border-line bg-ink-900"
        }`}
        role="switch"
        aria-checked={checked}
        aria-label={label}
      >
        <span
          className={`absolute top-0.5 w-5 h-5 transition-all ${
            checked ? "left-[26px] bg-neon-cyan shadow-glow-soft" : "left-0.5 bg-fg-muted"
          }`}
        />
      </button>
    </div>
  );
}

function Row({
  k,
  v,
  tone,
}: {
  k: string;
  v: string;
  tone?: "green" | "cyan" | "magenta";
}) {
  return (
    <div className="flex items-center justify-between border-b border-line pb-2">
      <dt className="text-fg-muted uppercase text-[0.7rem] tracking-widest2">{k}</dt>
      <dd>{tone ? <Chip tone={tone}>{v}</Chip> : <span className="text-fg">{v}</span>}</dd>
    </div>
  );
}
