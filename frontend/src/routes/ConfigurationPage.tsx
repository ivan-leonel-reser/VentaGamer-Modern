import { useId } from "react";
import { useTranslation } from "react-i18next";
import { AUTO_REFRESH_MS, THEMES, usePreferences } from "../features/preferences/preferences.store";
import { useAuthStore } from "../features/auth/auth.store";
import { LanguageSwitcher } from "../components/LanguageSwitcher";
import { Button } from "../components/ui/Button";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { StatTile } from "../components/ui/StatTile";
import { useToast } from "../components/ui/toastContext";

export function ConfigurationPage() {
  // Selectores de grano fino y sin copiar permisos a estado local: si el
  // server revoca el rol, el proximo render ya lo refleja.
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const toast = useToast();
  const themeLegendId = useId();

  /** Preferencias persistidas por dispositivo; se aplican al instante sobre `<html>`. */
  const theme = usePreferences((s) => s.theme);
  const scanlines = usePreferences((s) => s.scanlines);
  const reduceMotion = usePreferences((s) => s.reduceMotion);
  const autoRefresh = usePreferences((s) => s.autoRefresh);
  const setPreference = usePreferences((s) => s.set);
  const resetPreferences = usePreferences((s) => s.reset);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("config.eyebrow")} title={t("config.title")} subtitle={t("config.subtitle")} />

      {user && (
        <section aria-labelledby="config-account" className="space-y-3">
          <h2 id="config-account" className="sr-only">
            {t("config.account")}
          </h2>
          <div className="grid md:grid-cols-3 gap-3">
            <StatTile label={t("auth.fields.username")} value={user.username} />
            <StatTile label={t("layout.role")} value={user.roleName} tone="magenta" />
            <StatTile label={t("config.permissions")} value={user.permissions.length} tone="green" hint={t("config.permissionsHint")} />
          </div>
        </section>
      )}

      <Panel padding="lg" className="space-y-5" aria-labelledby="config-appearance">
        <div>
          <h2 id="config-appearance" className="h-display text-2xl">
            {t("config.appearance")}
          </h2>
          <p className="text-fg-muted text-sm">{t("config.appearanceHint")}</p>
        </div>

        <fieldset aria-labelledby={themeLegendId}>
          <legend id={themeLegendId} className="label">
            {t("config.theme")}
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {THEMES.map((th) => (
              <button
                key={th.id}
                type="button"
                onClick={() => setPreference("theme", th.id)}
                aria-pressed={theme === th.id}
                className={`px-3 py-3 border font-display uppercase text-xs tracking-widest2 transition-all ${
                  theme === th.id
                    ? "border-neon-cyan text-neon-cyan bg-neon-cyan/5 shadow-glow-soft"
                    : "border-line text-fg-muted hover:border-neon-cyan/50"
                }`}
              >
                <span aria-hidden>{th.icon}</span> {t(`config.themes.${th.id}.label`)}
                <span className="block font-mono text-[0.7rem] normal-case tracking-normal text-fg-muted mt-1">
                  {t(`config.themes.${th.id}.hint`)}
                </span>
              </button>
            ))}
          </div>
        </fieldset>

        <ToggleRow
          checked={scanlines}
          onChange={(v) => setPreference("scanlines", v)}
          label={t("config.scanlines")}
          hint={t("config.scanlinesHint")}
        />
        <ToggleRow
          checked={reduceMotion}
          onChange={(v) => setPreference("reduceMotion", v)}
          label={t("config.reduceMotion")}
          hint={t("config.reduceMotionHint")}
        />
        <ToggleRow
          checked={autoRefresh}
          onChange={(v) => setPreference("autoRefresh", v)}
          label={t("config.autoRefresh")}
          hint={t("config.autoRefreshHint", { seconds: AUTO_REFRESH_MS / 1000 })}
        />
      </Panel>

      <Panel padding="lg" className="space-y-3" aria-labelledby="config-language">
        <h2 id="config-language" className="h-display text-2xl">
          {t("layout.language")}
        </h2>
        <p className="text-fg-muted text-sm">{t("config.languageHint")}</p>
        <LanguageSwitcher />
      </Panel>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-xs text-fg-muted">{t("config.storageInfo")}</p>
        <Button
          variant="ghost"
          onClick={() => {
            resetPreferences();
            toast.info(t("config.resetDone"));
          }}
        >
          {t("config.reset")}
        </Button>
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
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3 border border-line hover:border-neon-cyan/50 transition-colors">
      <div>
        <div id={`${id}-label`} className="font-display font-semibold">
          {label}
        </div>
        {hint && (
          <div id={`${id}-hint`} className="text-xs text-fg-muted">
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
        aria-labelledby={`${id}-label`}
        aria-describedby={hint ? `${id}-hint` : undefined}
      >
        <span
          aria-hidden
          className={`absolute top-0.5 w-5 h-5 transition-all ${
            checked ? "left-[26px] bg-neon-cyan shadow-glow-soft" : "left-0.5 bg-fg-muted"
          }`}
        />
      </button>
    </div>
  );
}
