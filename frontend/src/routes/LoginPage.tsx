import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { login } from "../features/auth/auth.api";
import { useAuthStore } from "../features/auth/auth.store";
import { startSession } from "../features/auth/session";
import { toApiError } from "../lib/errors";
import { Button } from "../components/ui/Button";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { Field } from "../components/ui/Field";
import { GlitchText } from "../components/ui/GlitchText";
import { Panel } from "../components/ui/Panel";

/**
 * Atajos de desarrollo. NO se compilan en produccion (`import.meta.env.DEV`
 * los deja fuera del bundle) porque los usuarios demo no existen ahi.
 */
const DEMO_USERS = [
  { username: "cliente", password: "Cliente123!", role: "USER" },
  { username: "admin", password: "Admin123!", role: "ADMIN" },
  { username: "webmaster", password: "WebMaster123!", role: "WEBMASTER" },
  { username: "tester", password: "Tester123!", role: "TESTER" },
];

/** Solo aceptamos rutas internas: `?return=https://evil.com` no redirige afuera. */
export function safeReturnTo(raw: string | null): string {
  if (!raw) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  // Volver a /login despues de loguearse dejaria al usuario en un loop.
  if (raw === "/login" || raw.startsWith("/login?")) return "/";
  return raw;
}

export function LoginPage() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const returnTo = safeReturnTo(searchParams.get("return"));

  const [username, setUsername] = useState(import.meta.env.DEV ? "cliente" : "");
  const [password, setPassword] = useState(import.meta.env.DEV ? "Cliente123!" : "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);

  // Ya logueado (p. ej. otra pestana inicio sesion): no tiene sentido el form.
  if (user && !loading) return <Navigate to={returnTo} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setLoading(true);
    setError(null);
    try {
      const res = await login({ username: username.trim(), password });
      startSession(res);
      // El guard manda a `/login?return=<ruta>`: cerramos ese viaje de ida.
      navigate(returnTo, { replace: true });
    } catch (err) {
      const apiErr = toApiError(err);
      // Sin codigo (backend viejo): los status conocidos tienen texto propio.
      setError(
        apiErr.code
          ? apiErr.message
          : apiErr.status === 401
            ? t("errors.codes.credenciales_invalidas")
            : apiErr.status === 423
              ? t("errors.codes.usuario_bloqueado")
              : apiErr.message
      );
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[80dvh] grid lg:grid-cols-2 gap-10 items-center -mt-4">
      {/* Izquierda — branding */}
      <div className="hidden lg:flex flex-col gap-6 max-w-lg">
        <div aria-hidden className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-magenta">
          {t("auth.login.eyebrow")}
        </div>
        <p aria-hidden className="font-display font-black uppercase text-6xl leading-[0.95]">
          {t("auth.login.heroBefore")} <br />
          <GlitchText className="text-neon-cyan text-glow-cyan">{t("auth.login.heroGlitch")}</GlitchText>{" "}
          {t("auth.login.heroAfter")}
        </p>
        <p className="text-fg-muted text-lg">{t("auth.login.heroDescription")}</p>

        {import.meta.env.DEV && (
          <div className="panel corners p-5 mt-2 space-y-3">
            <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan">
              {t("auth.login.demoTitle")}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_USERS.map((d) => (
                <button
                  key={d.username}
                  type="button"
                  onClick={() => {
                    setUsername(d.username);
                    setPassword(d.password);
                  }}
                  aria-pressed={username === d.username}
                  className={`text-left px-3 py-2 border transition-all ${
                    username === d.username
                      ? "border-neon-cyan bg-neon-cyan/5 text-neon-cyan shadow-glow-soft"
                      : "border-line hover:border-neon-cyan/60 text-fg"
                  }`}
                >
                  <div className="font-display font-bold text-xs tracking-widest2">[{d.role}]</div>
                  <div className="font-mono text-xs mt-0.5">{d.username}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Derecha — formulario */}
      <div className="w-full max-w-md mx-auto lg:mx-0 lg:ml-auto">
        <Panel corners glow padding="lg" className="relative animate-rise">
          <h1 className="h-display text-3xl mb-1">{t("auth.login.title")}</h1>
          <p className="text-fg-muted text-sm mb-6">{t("auth.login.subtitle")}</p>

          <form onSubmit={onSubmit} className="space-y-4" noValidate aria-describedby={error ? "login-error" : undefined}>
            <Field label={t("auth.fields.username")} required>
              <input
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="input font-mono"
                required
              />
            </Field>

            <Field label={t("auth.fields.password")} required>
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input font-mono"
                required
              />
            </Field>

            {error && (
              <div id="login-error">
                <ErrorBanner
                  tag={t("auth.errorTag")}
                  message={error}
                  className="animate-shake-x"
                  onDismiss={() => setError(null)}
                />
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              loading={loading}
              loadingLabel={t("auth.login.submitting")}
              disabled={!username.trim() || !password}
              className="!w-full !py-3"
            >
              <span aria-hidden>▶</span> {t("auth.login.submit")}
            </Button>
          </form>

          <div className="mt-6 pt-4 border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs font-mono uppercase tracking-widest2">
            <Link to="/register" className="inline-block py-1 text-neon-cyan hover:text-glow-cyan">
              + {t("auth.login.toRegister")}
            </Link>
            <Link to="/password-reset" className="inline-block py-1 text-fg-muted hover:text-neon-magenta">
              {t("auth.login.forgot")}
            </Link>
          </div>
        </Panel>
      </div>
    </div>
  );
}
