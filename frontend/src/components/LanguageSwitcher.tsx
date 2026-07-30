import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { fetchLanguages, loadLanguage } from "../lib/i18n";

type Props = {
  /**
   * Clases del contenedor. El header pasa `hidden sm:flex`; dentro del menu
   * hamburguesa se pasa `flex` para que en mobile SI se pueda cambiar idioma.
   */
  className?: string;
};

export function LanguageSwitcher({ className = "hidden sm:flex" }: Props) {
  const { i18n } = useTranslation();
  const selectId = `lang-${useId()}`;

  const langsQ = useQuery({
    queryKey: ["i18n-languages"],
    queryFn: fetchLanguages,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

  const options = langsQ.data ?? [{ code: "es", name: "Español" }];

  return (
    <div
      className={`${className} items-center gap-1.5 font-mono text-[0.6rem] uppercase tracking-widest2 text-fg-muted`}
    >
      <label htmlFor={selectId} className="text-neon-cyan">
        LANG
      </label>
      <select
        id={selectId}
        value={i18n.language}
        onChange={(e) => void loadLanguage(e.target.value)}
        aria-label="Idioma de la interfaz"
        className="bg-transparent border border-line hover:border-neon-cyan text-fg px-1.5 py-0.5 text-[0.65rem] font-mono tracking-widest2 cursor-pointer focus:border-neon-cyan transition-colors"
      >
        {options.map((l) => (
          <option key={l.code} value={l.code} className="bg-ink-900" title={l.name}>
            {l.code.toUpperCase()}
          </option>
        ))}
      </select>
    </div>
  );
}
