import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Chip } from "../components/ui/Chip";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";

const FAQ_IDS = ["account", "cart", "builder", "receipt", "admin", "session", "install"] as const;
const SHORTCUT_IDS = ["esc", "tab", "enter", "arrows"] as const;
const SHORTCUT_KEYS: Record<(typeof SHORTCUT_IDS)[number], string> = {
  esc: "Esc",
  tab: "Tab",
  enter: "↵",
  arrows: "← →",
};

export function HelpPage() {
  const { t } = useTranslation();
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  const baseId = useId();

  const quickLinks = [
    { to: "/", title: t("nav.catalog"), description: t("help.quick.catalog") },
    { to: "/build", title: t("nav.build"), description: t("help.quick.build") },
    { to: "/cart", title: t("nav.cart"), description: t("help.quick.cart") },
    { to: "/orders", title: t("nav.myOrders"), description: t("help.quick.orders") },
  ];

  return (
    <div className="space-y-10">
      <PageHeader eyebrow={t("help.eyebrow")} title={t("help.title")} subtitle={t("help.subtitle")} accent="cyan" />

      <section aria-labelledby={`${baseId}-quick`}>
        <h2 id={`${baseId}-quick`} className="font-mono text-xs uppercase tracking-widest2 text-neon-cyan mb-3">
          {t("help.quickTitle")}
        </h2>
        <ul className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {quickLinks.map((q) => (
            <li key={q.to}>
              <Link to={q.to} className="panel corners block h-full px-4 py-4 hover:panel-glow group transition-all">
                <span className="block font-display font-bold text-sm group-hover:text-neon-cyan transition-colors">
                  {q.title}
                </span>
                <span className="block text-xs text-fg-muted mt-1">{q.description}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section id="faq" aria-labelledby={`${baseId}-faq`}>
        <div className="flex items-end justify-between mb-4 gap-3">
          <h2 id={`${baseId}-faq`} className="h-display text-3xl">
            {t("help.faqTitle")}
          </h2>
          <Chip tone="muted">{t("help.faqCount", { count: FAQ_IDS.length })}</Chip>
        </div>

        <div className="space-y-2">
          {FAQ_IDS.map((id, i) => {
            const open = openIdx === i;
            const panelId = `${baseId}-faq-${id}`;
            return (
              <Panel key={id} padding="none" className={open ? "panel-glow" : ""}>
                <h3>
                  <button
                    type="button"
                    onClick={() => setOpenIdx(open ? null : i)}
                    aria-expanded={open}
                    aria-controls={panelId}
                    className="w-full text-left px-5 py-4 flex items-center justify-between gap-3"
                  >
                    <span className="font-display font-semibold">{t(`help.faq.${id}.q`)}</span>
                    <span
                      aria-hidden
                      className={`font-mono text-xs transition-colors ${open ? "text-neon-cyan" : "text-fg-muted"}`}
                    >
                      {open ? "[ — ]" : "[ + ]"}
                    </span>
                  </button>
                </h3>
                <div id={panelId} hidden={!open} className="px-5 pb-4 text-fg-muted border-t border-line/60 pt-3">
                  {t(`help.faq.${id}.a`)}
                </div>
              </Panel>
            );
          })}
        </div>
      </section>

      <section aria-labelledby={`${baseId}-keys`}>
        <h2 id={`${baseId}-keys`} className="font-mono text-xs uppercase tracking-widest2 text-neon-cyan mb-3">
          {t("help.shortcutsTitle")}
        </h2>
        <Panel padding="md">
          <dl className="grid sm:grid-cols-2 gap-x-8 gap-y-2">
            {SHORTCUT_IDS.map((id) => (
              <div key={id} className="flex items-center justify-between gap-3">
                <dt>
                  <kbd className="px-2 py-0.5 border border-line bg-ink-900 font-mono text-xs text-neon-cyan">
                    {SHORTCUT_KEYS[id]}
                  </kbd>
                </dt>
                <dd className="text-fg-muted text-sm text-right">{t(`help.shortcuts.${id}`)}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      </section>

      <section id="tos" aria-labelledby={`${baseId}-tos`}>
        <Panel padding="lg" className="space-y-2">
          <h2 id={`${baseId}-tos`} className="h-display text-2xl">
            {t("help.termsTitle")}
          </h2>
          <p className="text-fg-muted">{t("help.terms1")}</p>
          <p className="text-fg-muted">{t("help.terms2")}</p>
        </Panel>
      </section>

      <section aria-labelledby={`${baseId}-support`}>
        <Panel corners glow padding="lg">
          <h2 id={`${baseId}-support`} className="h-display text-2xl mb-2">
            {t("help.supportTitle")}
          </h2>
          <p className="text-fg-muted">{t("help.supportDescription")}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <a href="mailto:soporte@ventagamer.dev" className="btn btn-primary">
              <span aria-hidden>✉</span> {t("help.supportEmail")}
            </a>
            <a
              href="https://github.com/BabyPop666/VentaGamer-Modern/issues"
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-ghost"
            >
              {t("help.reportBug")}
              <span className="sr-only"> {t("help.newTab")}</span>
            </a>
          </div>
        </Panel>
      </section>
    </div>
  );
}
