import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { Panel } from "../../components/ui/Panel";
import { Spinner } from "../../components/ui/Spinner";
import { formatNumber, formatPrice } from "../../lib/format";
import { queryKeys } from "../../lib/queryKeys";
import { SaveBuildButton } from "../builds/SaveBuildButton";
import { useAddManyToCart } from "../cart/useAddToCart";
import { checkBuild, getCandidates } from "../compatibility/compatibility.api";
import type { ComponentType } from "../compatibility/compatibility.types";
import { BUILD_STEP_ORDER, componentTypeLabel, componentTypeShort } from "../compatibility/componentTypes";
import { OptionCard, ProfileSummary } from "../compatibility/OptionCard";
import { BuildItemRow } from "./BuildItemRow";
import { parsePicks, serializePicks } from "./buildParams";
import type { BuildModeProps } from "./buildParams";
import { RuleList } from "./RuleList";

/** Modo 2 del armador: pieza por pieza, cada paso filtra con lo ya elegido. */
export function StepMode({ params, setParam }: BuildModeProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const picks = parsePicks(params.get("picks"));
  const rawStep = Number(params.get("step") ?? "0");
  const step = Math.min(BUILD_STEP_ORDER.length, Math.max(0, Number.isFinite(rawStep) ? Math.trunc(rawStep) : 0));
  const done = step >= BUILD_STEP_ORDER.length;

  const context = picks.filter((id) => id > 0);
  const contextKey = context.join(",");
  const currentType: ComponentType | undefined = BUILD_STEP_ORDER[step];
  const { addMany, isPending } = useAddManyToCart();

  // Contexto acumulado: cada paso filtra con TODO lo elegido antes (§2.2).
  const candidatesQ = useQuery({
    queryKey: queryKeys.compatibility.candidates(String(currentType), contextKey),
    queryFn: () => getCandidates({ type: currentType as ComponentType, context, take: 12 }),
    enabled: !done && !!currentType,
  });

  // El check da los titulos de lo elegido (para el riel) + consumo en vivo.
  const checkQ = useQuery({
    queryKey: queryKeys.compatibility.check(contextKey),
    queryFn: () => checkBuild(context),
    enabled: context.length > 0,
  });
  const check = checkQ.data;

  const itemByType = new Map((check?.items ?? []).map((item) => [String(item.componentType), item]));

  function choose(productId: number) {
    const next = [...picks];
    next[step] = productId;
    setParam({ picks: serializePicks(next), step: String(step + 1) });
  }

  const goToStep = (target: number) => setParam({ step: String(target) });

  function skip() {
    const next = [...picks];
    next[step] = 0;
    setParam({ picks: serializePicks(next), step: String(step + 1) });
  }

  const reset = () => setParam({ picks: undefined, step: undefined });

  async function addAll() {
    const items = (check?.items ?? []).map((item) => ({ productId: item.productId, title: item.title }));
    const result = await addMany(items);
    if (result && result.failed.length === 0) navigate("/cart");
  }

  const progress = Math.round(((done ? BUILD_STEP_ORDER.length : step) / BUILD_STEP_ORDER.length) * 100);
  const stepNumber = Math.min(step + 1, BUILD_STEP_ORDER.length);

  return (
    <div className="space-y-6">
      {/* Barra de progreso + consumo en vivo */}
      <Panel corners padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-cyan">
            {t("build.steps.progress", {
              step: stepNumber,
              total: BUILD_STEP_ORDER.length,
              count: context.length,
            })}
          </div>
          <dl className="flex flex-wrap items-center gap-3 font-mono text-xs">
            <div className="flex gap-1">
              <dt className="text-fg-muted">{t("build.stats.power")}</dt>
              <dd className="text-neon-magenta font-bold">{formatNumber(check?.estimatedWatts ?? 0)} W</dd>
            </div>
            <div className="flex gap-1">
              <dt className="text-fg-muted">{t("build.stats.psu")}</dt>
              <dd className="text-neon-cyan font-bold">{formatNumber(check?.recommendedPsuWatts ?? 0)} W</dd>
            </div>
            <div className="flex gap-1">
              <dt className="text-fg-muted">{t("cart.rowSubtotal")}</dt>
              <dd className="text-neon-cyan font-bold">{formatPrice(check?.total ?? 0)}</dd>
            </div>
            {checkQ.isFetching && <Spinner label={t("compat.panel.recalculating")} />}
          </dl>
        </div>

        <div
          className="h-1.5 bg-ink-800 border border-line overflow-hidden"
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t("build.steps.progressLabel")}
        >
          <div
            className="h-full bg-gradient-to-r from-neon-cyan to-neon-magenta transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* Riel de pasos: se puede volver a cualquiera */}
        <nav aria-label={t("build.steps.railLabel")}>
          <ol className="flex flex-wrap gap-1.5">
            {BUILD_STEP_ORDER.map((type, index) => {
              const item = itemByType.get(type);
              const active = !done && index === step;
              const tone = active ? "chip-magenta" : item ? "chip-green" : "chip-muted";
              return (
                <li key={type}>
                  <button
                    type="button"
                    onClick={() => goToStep(index)}
                    className={`chip ${tone} max-w-[16rem] min-h-[24px]`}
                    aria-current={active ? "step" : undefined}
                    aria-label={
                      item
                        ? t("build.steps.railItemChosen", { type: componentTypeLabel(type), title: item.title })
                        : t("build.steps.railItem", { type: componentTypeLabel(type) })
                    }
                  >
                    <span className="truncate" aria-hidden>
                      {componentTypeShort(type)}
                      {item ? ` · ${item.title}` : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {check && <ProfileSummary profile={check.profile} />}
      </Panel>

      <RuleList rules={check?.violations ?? []} tone="red" title={t("build.steps.violations")} />
      <RuleList rules={check?.warnings ?? []} tone="yellow" title={t("build.warnings")} />

      {/* Paso actual */}
      {!done && currentType && (
        <section className="space-y-4" aria-labelledby="build-step-title">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-2">
            <div>
              <h2 id="build-step-title" className="h-display text-2xl">
                {componentTypeLabel(currentType)}
              </h2>
              <p className="text-sm text-fg-muted">
                {context.length === 0 ? t("build.steps.firstHint") : t("build.steps.filteredHint")}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" disabled={step === 0} onClick={() => goToStep(step - 1)}>
                <span aria-hidden>←</span> {t("common.back")}
              </Button>
              <Button variant="ghost" size="sm" onClick={skip}>
                {t("build.steps.skip")} <span aria-hidden>→</span>
              </Button>
            </div>
          </div>

          {candidatesQ.isLoading && (
            <div className="py-12 flex justify-center">
              <Spinner label={t("specs.compatLoading")} />
            </div>
          )}

          {candidatesQ.isError && (
            <ErrorBanner tag={t("compat.tag")} error={candidatesQ.error} onRetry={() => void candidatesQ.refetch()} />
          )}

          {candidatesQ.data && candidatesQ.data.length === 0 && (
            <EmptyState
              icon="⊘"
              title={t("build.steps.noneTitle")}
              description={t("build.steps.noneDescription")}
              action={
                <Button variant="primary" onClick={() => goToStep(Math.max(0, step - 1))}>
                  <span aria-hidden>←</span> {t("build.steps.stepBack")}
                </Button>
              }
            />
          )}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {(candidatesQ.data ?? []).map((option) => (
              <OptionCard
                key={option.productId}
                option={option}
                actionLabel={t("build.steps.choose")}
                selected={picks[step] === option.productId}
                onAction={(picked) => choose(picked.productId)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Resumen final */}
      {done && (
        <section className="space-y-4" aria-labelledby="build-summary-title">
          {context.length === 0 ? (
            <EmptyState
              icon="∅"
              title={t("build.steps.emptyTitle")}
              description={t("build.steps.emptyDescription")}
              action={
                <Button variant="primary" onClick={reset}>
                  <span aria-hidden>↻</span> {t("build.steps.restart")}
                </Button>
              }
            />
          ) : (
            <Panel padding="none" className="overflow-hidden">
              <div className="px-4 py-3 border-b border-line bg-ink-700/40 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 id="build-summary-title" className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-cyan">
                    {t("build.steps.summaryTitle")}
                  </h2>
                  <p className="text-sm text-fg-muted mt-0.5">{check?.summary ?? t("build.steps.summaryFallback")}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" onClick={reset}>
                    <span aria-hidden>↻</span> {t("build.steps.restart")}
                  </Button>
                  <SaveBuildButton
                    items={(check?.items ?? []).map((item) => ({ productId: item.productId, quantity: 1 }))}
                    defaultName={t("build.modeSteps")}
                  />
                  <Button
                    variant="magenta"
                    loading={isPending}
                    loadingLabel={t("build.addingAll")}
                    disabled={!check || check.items.length === 0}
                    onClick={() => void addAll()}
                  >
                    <span aria-hidden>▶</span> {t("build.addAll", { count: context.length })}
                  </Button>
                </div>
              </div>
              <ul>
                {(check?.items ?? []).map((item) => (
                  <BuildItemRow key={item.productId} item={item} />
                ))}
              </ul>
              <div className="px-4 py-3 border-t border-line flex items-center justify-between">
                <span className="font-display uppercase tracking-widest2 text-fg-muted text-sm">{t("cart.total")}</span>
                <span className="font-display font-black text-2xl text-neon-cyan text-glow-cyan">
                  {formatPrice(check?.total ?? 0)}
                </span>
              </div>
            </Panel>
          )}

          {check && check.missingTypes.length > 0 && (
            <ErrorBanner
              tag={t("build.missingTag")}
              message={t("build.steps.missing", {
                types: check.missingTypes.map((type) => componentTypeLabel(type)).join(" · "),
              })}
            />
          )}
        </section>
      )}
    </div>
  );
}
