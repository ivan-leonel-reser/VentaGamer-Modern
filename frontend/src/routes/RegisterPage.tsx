import { useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { register } from "../features/auth/auth.api";
import { startSession } from "../features/auth/session";
import { fieldError, toApiError } from "../lib/errors";
import type { ApiError } from "../lib/errors";
import { LANGUAGE_NAMES, SUPPORTED_LANGUAGES, normalizeLanguage } from "../lib/i18n";
import { Button } from "../components/ui/Button";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { Field } from "../components/ui/Field";
import { GlitchText } from "../components/ui/GlitchText";
import { Panel } from "../components/ui/Panel";

/**
 * Reglas del server (`RegisterRequest` en AuthDtos.cs): usuario 3-40 de
 * `[a-zA-Z0-9._-]` y contrasena de al menos 10 caracteres.
 */
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,40}$/;
const MIN_PASSWORD_LENGTH = 10;

type Strength = { level: 0 | 1 | 2 | 3 | 4 | 5; pct: number; tone: "red" | "magenta" | "cyan" | "green" };

function passwordStrength(p: string): Strength {
  let score = 0;
  if (p.length >= MIN_PASSWORD_LENGTH) score++;
  if (/[A-Z]/.test(p)) score++;
  if (/[a-z]/.test(p)) score++;
  if (/[0-9]/.test(p)) score++;
  if (/[^a-zA-Z0-9]/.test(p)) score++;
  const tone: Strength["tone"] = score <= 1 ? "red" : score <= 3 ? "magenta" : score === 4 ? "cyan" : "green";
  return { level: score as Strength["level"], pct: score * 20, tone };
}

const TONE_BG = { green: "bg-neon-green", cyan: "bg-neon-cyan", magenta: "bg-neon-magenta", red: "bg-neon-red" };
const TONE_TEXT = { green: "text-neon-green", cyan: "text-neon-cyan", magenta: "text-neon-magenta", red: "text-neon-red" };

export function RegisterPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [language, setLanguage] = useState(() => normalizeLanguage(i18n.language));
  const [accept, setAccept] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<ApiError | null>(null);
  const submitting = useRef(false);

  const strength = useMemo(() => passwordStrength(password), [password]);
  const mismatch = confirm.length > 0 && password !== confirm;
  const usernameInvalid = username.length > 0 && !USERNAME_PATTERN.test(username.trim());
  const passwordShort = password.length > 0 && password.length < MIN_PASSWORD_LENGTH;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    setError(null);
    setServerError(null);
    const handle = username.trim();
    if (!handle) return setError(t("auth.register.errors.usernameRequired"));
    if (!USERNAME_PATTERN.test(handle)) return setError(t("auth.register.errors.usernameFormat"));
    if (password.length < MIN_PASSWORD_LENGTH)
      return setError(t("auth.register.errors.passwordLength", { min: MIN_PASSWORD_LENGTH }));
    if (mismatch) return setError(t("auth.register.errors.mismatch"));
    if (!accept) return setError(t("auth.register.errors.terms"));

    submitting.current = true;
    setLoading(true);
    try {
      const res = await register({ username: handle, password, languageCode: language });
      startSession(res);
      navigate("/", { replace: true });
    } catch (err) {
      const apiError = toApiError(err);
      setServerError(apiError);
      setError(apiError.message);
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  }

  const benefits = [
    t("auth.register.benefits.cart"),
    t("auth.register.benefits.history"),
    t("auth.register.benefits.builder"),
    t("auth.register.benefits.language"),
  ];

  return (
    <div className="min-h-[80dvh] grid lg:grid-cols-[0.95fr_1.05fr] gap-10 items-center -mt-4">
      {/* Izquierda — beneficios */}
      <div className="hidden lg:flex flex-col gap-6 max-w-lg">
        <div aria-hidden className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-magenta">
          {t("auth.register.eyebrow")}
        </div>
        <p aria-hidden className="font-display font-black uppercase text-6xl leading-[0.95]">
          {t("auth.register.heroBefore")} <br />
          <GlitchText className="text-neon-magenta text-glow-magenta">{t("auth.register.heroGlitch")}</GlitchText>
        </p>
        <p className="text-fg-muted text-lg">{t("auth.register.heroDescription")}</p>
        <ul className="space-y-2 text-sm">
          {benefits.map((b) => (
            <li key={b} className="flex items-start gap-3">
              <span aria-hidden className="text-neon-cyan font-mono text-xs mt-1">
                [+]
              </span>
              <span className="text-fg-muted">{b}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Derecha — formulario */}
      <div className="w-full max-w-lg mx-auto lg:mx-0 lg:ml-auto">
        <Panel corners glow padding="lg" className="animate-rise">
          <h1 className="h-display text-3xl mb-1">{t("auth.register.title")}</h1>
          <p className="text-fg-muted text-sm mb-6">{t("auth.register.subtitle")}</p>

          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <Field
              label={t("auth.fields.username")}
              required
              hint={t("auth.register.usernameHint")}
              error={
                usernameInvalid
                  ? t("auth.register.errors.usernameFormatShort")
                  : fieldError(serverError, "username")
              }
            >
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

            <Field
              label={t("auth.fields.password")}
              required
              hint={t("auth.register.passwordHint", { min: MIN_PASSWORD_LENGTH })}
              error={passwordShort ? t("auth.register.errors.passwordShort") : fieldError(serverError, "password")}
            >
              {(control) => (
                <>
                  <div className="relative">
                    <input
                      {...control}
                      type={showPassword ? "text" : "password"}
                      name="new-password"
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="input font-mono !pr-20"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-pressed={showPassword}
                      aria-label={showPassword ? t("auth.hidePassword") : t("auth.showPassword")}
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[24px] px-2 py-1 font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-muted hover:text-neon-cyan"
                    >
                      {showPassword ? t("auth.hide") : t("auth.show")}
                    </button>
                  </div>
                  {password && (
                    <div className="mt-2">
                      <div className="h-1 bg-ink-700 overflow-hidden relative" aria-hidden>
                        <div
                          className={`h-full transition-all duration-300 ${TONE_BG[strength.tone]}`}
                          style={{ width: `${strength.pct}%`, boxShadow: "0 0 10px currentColor" }}
                        />
                      </div>
                      <div
                        className={`mt-1 font-mono text-[0.65rem] uppercase tracking-widest2 ${TONE_TEXT[strength.tone]}`}
                        aria-live="polite"
                      >
                        {t("auth.register.strengthLabel", {
                          level: t(`auth.register.strength.${strength.level}`),
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </Field>

            <Field
              label={t("auth.register.confirm")}
              required
              error={mismatch ? t("auth.register.errors.mismatchShort") : undefined}
            >
              <input
                type={showPassword ? "text" : "password"}
                name="confirm-password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="input font-mono"
                required
              />
            </Field>

            <Field label={t("auth.register.language")}>
              <select
                value={language}
                onChange={(e) => setLanguage(normalizeLanguage(e.target.value))}
                className="input"
              >
                {SUPPORTED_LANGUAGES.map((code) => (
                  <option key={code} value={code} lang={code}>
                    {LANGUAGE_NAMES[code]}
                  </option>
                ))}
              </select>
            </Field>

            <div className="flex items-start gap-3 text-sm font-medium">
              <input
                id="register-accept"
                type="checkbox"
                checked={accept}
                onChange={(e) => setAccept(e.target.checked)}
                className="accent-neon-cyan mt-0.5 w-5 h-5 shrink-0"
                aria-required
              />
              <label htmlFor="register-accept" className="text-fg-muted cursor-pointer select-none">
                {t("auth.register.acceptBefore")}{" "}
                <Link to="/help#tos" className="text-neon-cyan underline">
                  {t("auth.register.acceptLink")}
                </Link>
                .
              </label>
            </div>

            {error && (
              <ErrorBanner
                tag={t("auth.errorTag")}
                message={error}
                className="animate-shake-x"
                onDismiss={() => setError(null)}
              />
            )}

            <Button
              type="submit"
              variant="magenta"
              loading={loading}
              loadingLabel={t("auth.register.submitting")}
              className="!w-full !py-3"
            >
              <span aria-hidden>▶</span> {t("auth.register.submit")}
            </Button>
          </form>

          <div className="mt-6 pt-4 border-t border-line text-center text-xs font-mono uppercase tracking-widest2 text-fg-muted">
            {t("auth.register.haveAccount")}{" "}
            <Link to="/login" className="inline-block py-1 text-neon-cyan hover:text-glow-cyan">
              {t("auth.login.title")} <span aria-hidden>→</span>
            </Link>
          </div>
        </Panel>
      </div>
    </div>
  );
}
