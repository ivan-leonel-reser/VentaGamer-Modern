import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { GlitchText } from "../components/ui/GlitchText";
import { Panel } from "../components/ui/Panel";

/**
 * Recuperacion de acceso.
 *
 * Antes habia un formulario que "simulaba" el envio con un `setTimeout` y
 * decia que iban a llegar instrucciones que nunca llegaban: el backend no
 * tiene endpoint de recuperacion. Hasta que exista, la pantalla explica el
 * camino real (un administrador restablece el acceso) sin prometer un mail.
 */
export function PasswordResetPage() {
  const { t } = useTranslation();
  const steps = [t("auth.reset.step1"), t("auth.reset.step2"), t("auth.reset.step3")];

  return (
    <div className="min-h-[80dvh] grid lg:grid-cols-2 gap-10 items-center -mt-4">
      <div className="hidden lg:flex flex-col gap-6 max-w-lg">
        <div aria-hidden className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-cyan">
          {t("auth.reset.eyebrow")}
        </div>
        <p aria-hidden className="font-display font-black uppercase text-6xl leading-[0.95]">
          {t("auth.reset.heroBefore")} <br />
          <GlitchText className="text-neon-cyan text-glow-cyan">{t("auth.reset.heroGlitch")}</GlitchText>
        </p>
        <p className="text-fg-muted text-lg">{t("auth.reset.heroDescription")}</p>
      </div>

      <div className="w-full max-w-md mx-auto lg:mx-0 lg:ml-auto">
        <Panel corners glow padding="lg" className="animate-rise">
          <h1 className="h-display text-3xl mb-1">{t("auth.reset.title")}</h1>
          <p className="text-fg-muted text-sm mb-6">{t("auth.reset.subtitle")}</p>

          <ol className="space-y-3 text-sm">
            {steps.map((step, i) => (
              <li key={step} className="flex gap-3">
                <span aria-hidden className="font-mono text-neon-cyan shrink-0">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="text-fg">{step}</span>
              </li>
            ))}
          </ol>

          <div className="mt-6 flex flex-col gap-3">
            <Link to="/help" className="btn btn-primary !w-full">
              {t("auth.reset.contactSupport")}
            </Link>
            <Link to="/login" className="btn btn-ghost !w-full">
              <span aria-hidden>←</span> {t("auth.reset.backToLogin")}
            </Link>
          </div>

          <div className="mt-6 pt-4 border-t border-line text-center text-xs font-mono uppercase tracking-widest2">
            <Link to="/register" className="inline-block py-1 text-fg-muted hover:text-neon-magenta">
              + {t("auth.login.toRegister")}
            </Link>
          </div>
        </Panel>
      </div>
    </div>
  );
}
