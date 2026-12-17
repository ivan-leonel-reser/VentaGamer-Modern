import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { GlitchText } from "../components/ui/GlitchText";

export function NotFoundPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <div className="min-h-[70dvh] grid place-items-center text-center relative -mt-4">
      <div
        aria-hidden
        className="absolute inset-0 bg-grid-strong opacity-30 pointer-events-none"
        style={{ backgroundSize: "32px 32px" }}
      />
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background: "radial-gradient(ellipse at center, rgba(255,45,149,0.18) 0%, transparent 60%)",
        }}
      />

      <div className="relative max-w-2xl px-6 animate-rise">
        <div
          aria-hidden
          className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-magenta mb-4 animate-glow-pulse"
        >
          [ 0x0404 · NOT_FOUND ]
        </div>

        <div className="font-display font-black text-[8rem] md:text-[14rem] leading-none">
          <GlitchText className="text-neon-cyan text-glow-cyan">404</GlitchText>
        </div>

        <h1 className="h-display text-3xl md:text-4xl mt-2">{t("notFound.title")}</h1>
        <p className="text-fg-muted text-lg mt-3 max-w-md mx-auto">{t("notFound.description")}</p>

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button variant="primary" onClick={() => navigate("/")}>
            <span aria-hidden>▶</span> {t("notFound.backToCatalog")}
          </Button>
          <Button variant="ghost" onClick={() => navigate(-1)}>
            <span aria-hidden>←</span> {t("common.back")}
          </Button>
          <Link to="/help" className="btn btn-magenta">
            <span aria-hidden>?</span> {t("nav.help")}
          </Link>
        </div>
      </div>
    </div>
  );
}
