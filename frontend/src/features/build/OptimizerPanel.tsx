import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Button } from "../../components/ui/Button";
import { Chip } from "../../components/ui/Chip";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { Panel } from "../../components/ui/Panel";
import { StatTile } from "../../components/ui/StatTile";
import { formatNumber, formatPrice } from "../../lib/format";
import { useAddManyToCart } from "../cart/useAddToCart";
import { optimizeBuild } from "../compatibility/compatibility.api";
import type { OptimizeOption, OptimizeResponse } from "../compatibility/compatibility.types";
import { componentTypeLabel } from "../compatibility/componentTypes";
import { amdahl, changedVersus, formatDecimal, formatPercentFraction, itemsToBuy, pruneRatio } from "./optimizerMath";

type Props = {
  budget: number;
  useCase: string;
  ownedIds: number[];
};

const HEADING_ID = "optimizer-results-title";

/**
 * U7 — "Ver las 3 mejores opciones": el optimizador exacto (branch and bound
 * en paralelo) contra el greedy de `/compatibility/build`. Se dispara a pedido
 * (es mas caro que el greedy) y el resultado vale solo para los parametros
 * con los que se pidio: si cambian el presupuesto o el uso, se oculta.
 */
export function OptimizerPanel({ budget, useCase, ownedIds }: Props) {
  const { t } = useTranslation();
  const ownedKey = ownedIds.join(",");
  const inputKey = `${budget}|${useCase}|${ownedKey}`;
  const headingRef = useRef<HTMLHeadingElement>(null);

  const mutation = useMutation({
    mutationFn: (vars: { key: string; budget: number; useCase: string; ownedIds: number[] }) =>
      optimizeBuild({
        budget: vars.budget,
        useCase: vars.useCase,
        ownedProductIds: vars.ownedIds,
        top: 3,
        parallel: true,
      }),
  });

  const fresh = mutation.variables?.key === inputKey;
  const result = fresh ? mutation.data : undefined;
  const error = fresh && mutation.isError ? mutation.error : null;

  // Foco al titulo del resultado: el lector de pantalla anuncia que llego.
  useEffect(() => {
    if (result) headingRef.current?.focus();
  }, [result]);

  const run = () => mutation.mutate({ key: inputKey, budget, useCase, ownedIds });

  return (
    <section aria-labelledby="optimizer-title" className="space-y-4">
      <Panel corners padding="md" className="space-y-3">
        <p className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-magenta" aria-hidden>
          {t("optimizer.eyebrow")}
        </p>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-3xl">
            <h2 id="optimizer-title" className="font-display font-bold text-xl">
              {t("optimizer.title")}
            </h2>
            <p className="text-sm text-fg-muted mt-1">{t("optimizer.subtitle")}</p>
          </div>
          <Button
            variant="primary"
            loading={mutation.isPending}
            loadingLabel={t("optimizer.running")}
            onClick={run}
            data-testid="optimizer-run"
          >
            <span aria-hidden>◆</span> {result ? t("optimizer.rerun") : t("optimizer.run")}
          </Button>
        </div>
      </Panel>

      {error && <ErrorBanner tag={t("optimizer.errorTag")} error={error} onRetry={run} />}

      <div aria-live="polite">
        {result && <OptimizerResult result={result} headingRef={headingRef} />}
      </div>
    </section>
  );
}

function OptimizerResult({
  result,
  headingRef,
}: {
  result: OptimizeResponse;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const { t } = useTranslation();
  const options = [...result.options].sort((a, b) => a.rank - b.rank);
  const best = options[0];
  const { stats } = result;
  const law = amdahl(stats);
  const improved = result.improvementPct > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3
          id={HEADING_ID}
          ref={headingRef}
          tabIndex={-1}
          className="font-mono text-[0.75rem] uppercase tracking-widest2 text-neon-cyan outline-none focus-visible:ring-2 focus-visible:ring-neon-cyan"
        >
          {t("optimizer.resultsTitle")}
        </h3>
        <span className="text-sm text-fg-muted">{t("optimizer.resultsCount", { count: options.length })}</span>
      </div>

      {options.length === 0 ? (
        <ErrorBanner tag={t("optimizer.errorTag")} message={t("optimizer.noOptions")} />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-labelledby={HEADING_ID}>
          {options.map((option) => (
            <OptionColumn key={option.rank} option={option} best={best} />
          ))}
        </ul>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile
          label={t("optimizer.improvementLabel")}
          value={improved ? `+${formatDecimal(result.improvementPct)} %` : "0 %"}
          tone={improved ? "green" : "cyan"}
          hint={
            improved
              ? t("optimizer.improvementHint", {
                  best: formatDecimal(best?.score ?? 0, 4),
                  greedy: formatDecimal(result.greedyScore, 4),
                })
              : t("optimizer.improvementNone")
          }
        />
      </div>

      <Panel padding="md" className="space-y-3">
        <h3 className="font-mono text-[0.7rem] uppercase tracking-widest2 text-fg-muted">{t("optimizer.statsTitle")}</h3>
        <dl className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3" data-testid="optimizer-stats">
          <Metric label={t("optimizer.stats.nodes")} value={formatNumber(stats.nodesExplored)} />
          <Metric
            label={t("optimizer.stats.pruned")}
            value={formatNumber(stats.pruned)}
            hint={t("optimizer.stats.prunedHint", { pct: formatPercentFraction(pruneRatio(stats)) })}
          />
          <Metric
            label={t("optimizer.stats.workers")}
            value={formatNumber(stats.workers)}
            hint={t("optimizer.stats.workersHint", { items: formatNumber(stats.workItems) })}
          />
          <Metric label={t("optimizer.stats.elapsed")} value={t("optimizer.stats.ms", { value: formatDecimal(stats.elapsedMs) })} />
          <Metric
            label={t("optimizer.stats.sequential")}
            value={t("optimizer.stats.ms", { value: formatDecimal(stats.sequentialMs) })}
            hint={law ? t("optimizer.stats.sequentialHint", { pct: formatPercentFraction(law.serialFraction, 1) }) : undefined}
          />
          <Metric
            label={t("optimizer.stats.amdahl")}
            value={law === null ? "—" : t("optimizer.stats.times", { value: formatDecimal(law.maxSpeedup, 1) })}
            hint={t("optimizer.stats.amdahlHint", { workers: formatNumber(stats.workers) })}
          />
        </dl>
        <p className={`text-sm ${stats.exhaustive ? "text-neon-green" : "text-neon-yellow"}`}>
          <span aria-hidden>{stats.exhaustive ? "✓ " : "! "}</span>
          {stats.exhaustive ? t("optimizer.exhaustive") : t("optimizer.partial")}
        </p>
      </Panel>
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="border border-line/70 bg-ink-800/40 px-3 py-2 min-w-0">
      <dt className="text-[0.7rem] font-mono uppercase tracking-widest2 text-fg-muted">{label}</dt>
      <dd className="font-display font-bold text-lg text-neon-cyan break-words">{value}</dd>
      {hint && <dd className="text-xs text-fg-muted">{hint}</dd>}
    </div>
  );
}

function OptionColumn({ option, best }: { option: OptimizeOption; best: OptimizeOption | undefined }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { addMany, isPending } = useAddManyToCart();
  const [mine, setMine] = useState(false);
  const { build } = option;
  const isBest = option.rank === 1;
  const changed = best && !isBest ? changedVersus(best.build, build) : new Set<number>();
  const titleId = `optimizer-option-${option.rank}`;
  const toBuy = itemsToBuy(build);

  async function addAll() {
    setMine(true);
    try {
      const result = await addMany(toBuy.map((item) => ({ productId: item.productId, title: item.title })));
      if (result && result.failed.length === 0) navigate("/cart");
    } finally {
      setMine(false);
    }
  }

  return (
    <li className="min-w-0">
      <article
        aria-labelledby={titleId}
        className={`panel h-full flex flex-col ${isBest ? "panel-glow" : ""}`}
        data-testid="optimizer-option"
      >
        <header className="px-4 py-3 border-b border-line bg-ink-700/40 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 id={titleId} className="font-display font-bold text-lg">
              {t("optimizer.rank", { rank: option.rank })}
            </h4>
            {isBest && <Chip tone="green">{t("optimizer.best")}</Chip>}
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="text-fg-muted text-xs font-mono uppercase tracking-widest2">{t("optimizer.score")}</dt>
              <dd className="font-display font-bold text-neon-magenta">{formatDecimal(option.score, 4)}</dd>
            </div>
            <div>
              <dt className="text-fg-muted text-xs font-mono uppercase tracking-widest2">{t("optimizer.total")}</dt>
              <dd className="font-display font-bold text-neon-cyan">{formatPrice(build.total)}</dd>
            </div>
          </dl>
          <p className="text-xs text-fg-muted">
            {build.remaining >= 0
              ? t("optimizer.remaining", { amount: formatPrice(build.remaining) })
              : t("optimizer.overBudget", { amount: formatPrice(-build.remaining) })}
            {!isBest && changed.size > 0 && ` · ${t("optimizer.changed", { count: changed.size })}`}
          </p>
        </header>

        <ul aria-label={t("optimizer.componentsLabel", { rank: option.rank })} className="flex-1">
          {build.items.map((item) => (
            <li
              key={item.productId}
              className="px-4 py-2 border-b border-line/50 last:border-b-0 flex items-start justify-between gap-3 text-sm"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[0.7rem] font-mono uppercase tracking-widest2 text-fg-muted">
                    {componentTypeLabel(item.componentType)}
                  </span>
                  {changed.has(item.productId) && <Chip tone="magenta">{t("optimizer.changedChip")}</Chip>}
                </div>
                <span className="block leading-snug">{item.title}</span>
              </div>
              <span className="shrink-0 font-display font-semibold text-neon-cyan">{formatPrice(item.price)}</span>
            </li>
          ))}
        </ul>

        <footer className="px-4 py-3 border-t border-line space-y-2">
          {build.warnings.length > 0 && (
            <p className="text-xs text-neon-yellow">{t("optimizer.warnings", { count: build.warnings.length })}</p>
          )}
          <Button
            variant={isBest ? "magenta" : "neutral"}
            className="w-full justify-center"
            loading={mine && isPending}
            loadingLabel={t("optimizer.adding")}
            disabled={toBuy.length === 0 || (isPending && !mine)}
            onClick={() => void addAll()}
            aria-label={t("optimizer.addAllLabel", { rank: option.rank })}
          >
            {t("optimizer.addAll")}
          </Button>
        </footer>
      </article>
    </li>
  );
}
