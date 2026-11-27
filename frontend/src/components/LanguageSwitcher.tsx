import { useId } from "react";
import { useTranslation } from "react-i18next";
import { LANGUAGE_NAMES, SUPPORTED_LANGUAGES, loadLanguage, normalizeLanguage } from "../lib/i18n";

type Props = {
  /**
   * Clases del contenedor. El header pasa `hidden sm:flex`; dentro del menu
   * hamburguesa se pasa `flex` para que en mobile SI se pueda cambiar idioma.
   */
  className?: string;
};

/**
 * Selector de idioma. Las opciones son los idiomas que el front trae
 * traducidos (no la tabla `Languages`): ofrecer un idioma sin recursos
 * locales mostraba la UI en espanol igual.
 */
export function LanguageSwitcher({ className = "hidden sm:flex" }: Props) {
  const { t, i18n } = useTranslation();
  const selectId = `lang-${useId()}`;
  const current = normalizeLanguage(i18n.language);

  return (
    <div
      className={`${className} items-center gap-1.5 font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-muted`}
    >
      <label htmlFor={selectId} className="text-neon-cyan">
        <span aria-hidden>LANG</span>
        <span className="sr-only">{t("layout.language")}</span>
      </label>
      <select
        id={selectId}
        value={current}
        onChange={(e) => void loadLanguage(e.target.value)}
        className="bg-transparent border border-line hover:border-neon-cyan text-fg min-h-[28px] px-1.5 py-0.5 text-[0.7rem] font-mono tracking-widest2 cursor-pointer focus:border-neon-cyan transition-colors"
      >
        {SUPPORTED_LANGUAGES.map((code) => (
          <option key={code} value={code} lang={code} className="bg-ink-900">
            {code.toUpperCase()} · {LANGUAGE_NAMES[code]}
          </option>
        ))}
      </select>
    </div>
  );
}
