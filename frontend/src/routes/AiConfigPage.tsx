import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api";
import { toApiError } from "../lib/errors";
import { queryKeys } from "../lib/queryKeys";
import { useAuthStore } from "../features/auth/auth.store";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { Field } from "../components/ui/Field";
import { PageHeader } from "../components/ui/PageHeader";
import { Spinner } from "../components/ui/Spinner";
import { useToast } from "../components/ui/toastContext";

type AiConfig = {
  baseUrl: string;
  model: string;
  available: boolean;
  availableModels: string[] | null;
};

type TestResult = {
  available: boolean;
  message?: string;
  sample?: string;
};

/** Comandos de referencia para el administrador (no se traducen). */
const INSTALL_COMMANDS = "brew install ollama\nbrew services start ollama\nollama pull qwen2.5:7b";
const EXPOSE_COMMANDS = "launchctl setenv OLLAMA_HOST 0.0.0.0:11434\nbrew services restart ollama";

export function AiConfigPage() {
  // El guard de `roles.write` vive en <RequirePermission> (router).
  const { t } = useTranslation();
  const canWrite = useAuthStore((s) => s.hasPermission("roles.write"));
  const qc = useQueryClient();
  const toast = useToast();
  const formId = useId();
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const cfgQ = useQuery({
    queryKey: queryKeys.ai.config(),
    queryFn: async () => (await api.get<AiConfig>("/ai/config")).data,
  });
  const config = cfgQ.data;

  /** Inputs derivados de la config del server hasta que el usuario escribe. */
  const [draft, setDraft] = useState<{ baseUrl: string; model: string } | null>(null);
  const baseUrl = draft?.baseUrl ?? config?.baseUrl ?? "";
  const model = draft?.model ?? config?.model ?? "";
  const setBaseUrl = (value: string) => setDraft({ baseUrl: value, model });
  const setModel = (value: string) => setDraft({ baseUrl, model: value });

  const saveMut = useMutation({
    mutationFn: async () => {
      const payload: Record<string, string> = {};
      if (baseUrl.trim()) payload.baseUrl = baseUrl.trim();
      if (model.trim()) payload.model = model.trim();
      return (await api.put<AiConfig>("/ai/config", payload)).data;
    },
    onSuccess: () => {
      setDraft(null);
      void qc.invalidateQueries({ queryKey: queryKeys.ai.config() });
      void qc.invalidateQueries({ queryKey: queryKeys.ai.status() });
      toast.success(t("aiConfig.saved"));
    },
  });

  const testMut = useMutation({
    mutationFn: async () => (await api.post<TestResult>("/ai/config/test", { baseUrl: baseUrl.trim() })).data,
    onSuccess: (r) => setTestResult(r),
    onError: (err) => toast.error(toApiError(err).message, { title: t("aiConfig.testFailed") }),
  });

  if (cfgQ.isLoading)
    return (
      <div className="py-16 flex justify-center">
        <Spinner label={t("aiConfig.loading")} />
      </div>
    );

  if (!config)
    return (
      <EmptyState
        icon="⚠"
        headingLevel={1}
        title={t("aiConfig.errorTitle")}
        description={t("aiConfig.errorDescription")}
        action={
          <Button variant="primary" onClick={() => void cfgQ.refetch()}>
            <span aria-hidden>↻</span> {t("common.retry")}
          </Button>
        }
      />
    );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (canWrite && !saveMut.isPending) saveMut.mutate();
  }

  const models = config.availableModels ?? [];

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader eyebrow={t("aiConfig.eyebrow")} title={t("aiConfig.title")} subtitle={t("aiConfig.subtitle")} />

      <section aria-labelledby={`${formId}-status`} className="bg-ink-700/40 border border-line rounded-lg p-4 space-y-2">
        <h2 id={`${formId}-status`} className="font-mono text-xs uppercase tracking-widest2 text-fg-muted">
          {t("aiConfig.currentTitle")}
        </h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-fg-muted text-xs">{t("aiConfig.fields.baseUrl")}</dt>
            <dd className="text-neon-cyan font-mono break-all">{config.baseUrl}</dd>
          </div>
          <div>
            <dt className="text-fg-muted text-xs">{t("aiConfig.fields.model")}</dt>
            <dd className="text-neon-cyan font-mono">{config.model}</dd>
          </div>
          <div>
            <dt className="text-fg-muted text-xs">{t("aiConfig.connection")}</dt>
            <dd className={config.available ? "text-neon-green" : "text-neon-red"}>
              <span aria-hidden>{config.available ? "● " : "○ "}</span>
              {config.available ? t("chat.status.online") : t("chat.status.modelOffline")}
            </dd>
          </div>
          <div>
            <dt className="text-fg-muted text-xs">{t("aiConfig.availableModels")}</dt>
            <dd className="text-fg">{models.length > 0 ? models.join(", ") : "—"}</dd>
          </div>
        </dl>
      </section>

      <form id={formId} onSubmit={onSubmit} className="space-y-3" noValidate>
        <Field label={t("aiConfig.fields.baseUrl")} hint={t("aiConfig.baseUrlHint")}>
          <input
            type="url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            disabled={!canWrite}
            placeholder="http://localhost:11434"
            className="input font-mono text-sm w-full"
            autoComplete="off"
          />
        </Field>

        <Field label={t("aiConfig.fields.model")} hint={t("aiConfig.modelHint")}>
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            disabled={!canWrite}
            placeholder="qwen2.5:7b"
            className="input font-mono text-sm w-full"
            autoComplete="off"
          />
        </Field>
        {models.length > 0 && (
          <div className="flex flex-wrap gap-1" role="group" aria-label={t("aiConfig.availableModels")}>
            {models.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setModel(m)}
                disabled={!canWrite}
                aria-pressed={model === m}
                className="min-h-[24px] font-mono text-xs px-2 py-0.5 bg-ink-700 hover:bg-neon-cyan/20 hover:text-neon-cyan border border-line rounded"
              >
                {m}
              </button>
            ))}
          </div>
        )}

        {canWrite ? (
          <div className="flex flex-wrap gap-2 pt-2">
            <Button
              variant="ghost"
              type="button"
              onClick={() => testMut.mutate()}
              disabled={!baseUrl.trim()}
              loading={testMut.isPending}
              loadingLabel={t("aiConfig.testing")}
            >
              {t("aiConfig.test")}
            </Button>
            <Button variant="primary" type="submit" loading={saveMut.isPending} loadingLabel={t("common.processing")}>
              {t("common.save")}
            </Button>
          </div>
        ) : (
          <p className="text-xs text-fg-muted">{t("aiConfig.readOnly")}</p>
        )}

        <div aria-live="polite">
          {testResult && (
            <div
              className={`p-3 rounded border text-sm ${
                testResult.available
                  ? "border-neon-green/40 bg-neon-green/10 text-neon-green"
                  : "border-neon-red/40 bg-neon-red/10 text-neon-red"
              }`}
            >
              <p className="font-semibold">{testResult.available ? t("aiConfig.testOk") : t("aiConfig.testKo")}</p>
              {(testResult.message || testResult.sample) && (
                <p className="font-mono text-xs break-all mt-1">{testResult.message ?? testResult.sample}</p>
              )}
            </div>
          )}
        </div>

        {saveMut.isError && <ErrorBanner error={saveMut.error} onDismiss={() => saveMut.reset()} />}
      </form>

      <details className="bg-ink-700/30 border border-line rounded-lg p-4 text-sm">
        <summary className="cursor-pointer font-mono text-xs uppercase tracking-widest2 text-neon-cyan">
          {t("aiConfig.installTitle")}
        </summary>
        <ol className="mt-3 space-y-2 text-fg-muted text-sm list-decimal pl-5">
          <li>
            {t("aiConfig.install1")}
            <pre className="bg-ink-900 p-2 rounded mt-1 font-mono text-xs overflow-x-auto">{INSTALL_COMMANDS}</pre>
          </li>
          <li>
            {t("aiConfig.install2")}
            <pre className="bg-ink-900 p-2 rounded mt-1 font-mono text-xs overflow-x-auto">{EXPOSE_COMMANDS}</pre>
          </li>
          <li>{t("aiConfig.install3")}</li>
        </ol>
      </details>
    </div>
  );
}
