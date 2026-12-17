import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { Field } from "../../components/ui/Field";
import { Panel } from "../../components/ui/Panel";
import { Spinner } from "../../components/ui/Spinner";
import { StatTile } from "../../components/ui/StatTile";
import { formatNumber, formatPrice } from "../../lib/format";
import { queryKeys } from "../../lib/queryKeys";
import { useAuthStore } from "../auth/auth.store";
import { SaveBuildButton } from "../builds/SaveBuildButton";
import { getCart } from "../cart/cart.api";
import { useAddManyToCart } from "../cart/useAddToCart";
import { buildPc, getUseCases } from "../compatibility/compatibility.api";
import { componentTypeLabel, labelForUseCase } from "../compatibility/componentTypes";
import { BuildItemRow } from "./BuildItemRow";
import { DEFAULT_USE_CASE } from "./buildParams";
import type { BuildModeProps } from "./buildParams";
import { NegotiationPanel } from "./NegotiationPanel";
import { OptimizerPanel } from "./OptimizerPanel";
import { RuleList } from "./RuleList";

/** Modo 1 del armador: el motor arma la PC completa para un presupuesto. */
export function BudgetMode({ params, setParam }: BuildModeProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const budget = Number(params.get("budget") ?? "") || 0;
  const useCase = params.get("useCase") ?? DEFAULT_USE_CASE;
  const useOwned = params.get("owned") === "1";

  const [budgetInput, setBudgetInput] = useState(budget > 0 ? String(budget) : "");
  const { addMany, isPending } = useAddManyToCart();

  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canUseCart = !!user && hasPermission("cart.use");

  const useCasesQ = useQuery({
    queryKey: queryKeys.compatibility.useCases(),
    queryFn: getUseCases,
    staleTime: Infinity,
  });

  const cartQ = useQuery({
    queryKey: queryKeys.cart(),
    queryFn: getCart,
    enabled: canUseCart,
  });
  const cartItems = cartQ.data?.items ?? [];
  const ownedIds = useOwned ? cartItems.map((item) => item.productId) : [];

  const buildQ = useQuery({
    queryKey: queryKeys.compatibility.build(budget, useCase, ownedIds.join(",")),
    queryFn: () => buildPc({ budget, useCase, ownedProductIds: ownedIds }),
    enabled: budget > 0,
  });

  const build = buildQ.data;
  const toBuy = build?.items.filter((item) => !item.alreadyOwned) ?? [];

  async function addAll() {
    const result = await addMany(toBuy.map((item) => ({ productId: item.productId, title: item.title })));
    // Todo entro: al carrito. Parcial: se queda aca con el aviso de que falto.
    if (result && result.failed.length === 0) navigate("/cart");
  }

  return (
    <div className="space-y-6">
      <Panel corners padding="lg">
        <form
          className="flex flex-wrap gap-4 items-end"
          aria-label={t("build.budget.formLabel")}
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = Number(budgetInput);
            setParam({ budget: Number.isFinite(parsed) && parsed > 0 ? String(parsed) : undefined, useCase });
          }}
        >
          <Field label={t("build.budget.amount")} hint={t("build.budget.amountHint")} className="min-w-[180px]">
            {(control) => (
              <input
                {...control}
                type="number"
                min={1}
                // step="any": con un step numerico el navegador exige que el valor caiga
                // justo en la grilla min + n*step, y rechazaba montos redondos como 1200.
                step="any"
                inputMode="decimal"
                placeholder={formatNumber(1200)}
                value={budgetInput}
                onChange={(event) => setBudgetInput(event.target.value)}
                className="input"
              />
            )}
          </Field>

          <Field label={t("build.budget.useCase")} className="min-w-[220px]">
            <select value={useCase} onChange={(event) => setParam({ useCase: event.target.value })} className="input">
              {(useCasesQ.data ?? [DEFAULT_USE_CASE]).map((key) => (
                <option key={key} value={key}>
                  {labelForUseCase(key)}
                </option>
              ))}
            </select>
          </Field>

          <Button variant="primary" type="submit" loading={buildQ.isFetching} loadingLabel={t("build.budget.building")}>
            <span aria-hidden>▶</span> {t("build.budget.submit")}
          </Button>

          {canUseCart && cartItems.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-fg-muted min-h-[24px] pb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={useOwned}
                onChange={(event) => setParam({ owned: event.target.checked ? "1" : undefined })}
                className="accent-[color:var(--neon-cyan)] w-5 h-5"
              />
              {t("build.budget.useOwned", { count: cartItems.length })}
            </label>
          )}
        </form>
      </Panel>

      {buildQ.isError && (
        <ErrorBanner tag={t("build.tag")} error={buildQ.error} onRetry={() => void buildQ.refetch()} />
      )}

      {budget <= 0 && (
        <EmptyState
          icon="◈"
          headingLevel={2}
          title={t("build.budget.emptyTitle")}
          description={t("build.budget.emptyDescription")}
        />
      )}

      {buildQ.isLoading && (
        <div className="py-16 flex justify-center">
          <Spinner label={t("build.budget.building")} />
        </div>
      )}

      {build && (
        <div className="space-y-5" aria-live="polite">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatTile label={t("build.stats.total")} value={formatPrice(build.total)} />
            <StatTile
              label={t("build.stats.remaining")}
              value={formatPrice(build.remaining)}
              tone={build.remaining >= 0 ? "green" : "red"}
              hint={t("build.stats.remainingHint", { budget: formatPrice(build.budget) })}
            />
            <StatTile
              label={t("build.stats.power")}
              value={`${formatNumber(build.estimatedWatts)} W`}
              tone="magenta"
              hint={t("build.stats.powerHint")}
            />
            <StatTile
              label={t("build.stats.psu")}
              value={`${formatNumber(build.recommendedPsuWatts)} W`}
              hint={t("build.stats.psuHint")}
            />
          </div>

          <Panel padding="none" className="overflow-hidden">
            <div className="px-4 py-3 border-b border-line bg-ink-700/40 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-cyan">
                  {t("build.budget.resultTitle", { useCase: labelForUseCase(build.useCase) })}
                </h2>
                <p className="text-sm text-fg-muted mt-0.5">{build.summary}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <SaveBuildButton
                  items={build.items.map((item) => ({ productId: item.productId, quantity: 1 }))}
                  defaultName={t("builds.save.defaultName", {
                    useCase: labelForUseCase(build.useCase),
                    budget: formatPrice(build.budget),
                  })}
                />
                <Button
                  variant="magenta"
                  loading={isPending}
                  loadingLabel={t("build.addingAll")}
                  disabled={toBuy.length === 0}
                  onClick={() => void addAll()}
                >
                  <span aria-hidden>▶</span> {t("build.addAll", { count: toBuy.length })}
                </Button>
              </div>
            </div>
            <ul>
              {build.items.map((item) => (
                <BuildItemRow key={item.productId} item={item} />
              ))}
            </ul>
          </Panel>

          {build.missingTypes.length > 0 && (
            <ErrorBanner
              tag={t("build.incompleteTag")}
              message={t("build.budget.missing", {
                types: build.missingTypes.map((type) => componentTypeLabel(type)).join(" · "),
              })}
            />
          )}

          <RuleList rules={build.violations} tone="red" title={t("build.violations")} />
          <RuleList rules={build.warnings} tone="yellow" title={t("build.warnings")} />

          {build.notes.length > 0 && (
            <Panel padding="md">
              <h2 className="font-mono text-[0.7rem] uppercase tracking-widest2 text-fg-muted mb-2">
                {t("build.budget.notesTitle")}
                {build.repairIterations > 0 && ` · ${t("build.budget.repairs", { count: build.repairIterations })}`}
              </h2>
              <ul className="space-y-1 text-sm text-fg-muted">
                {build.notes.map((note, index) => (
                  <li key={`${note}-${index}`}>· {note}</li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}

      {/* U7 y U6: alternativas al greedy, a pedido (son mas caras). */}
      {build && (
        <>
          <OptimizerPanel budget={budget} useCase={useCase} ownedIds={ownedIds} />
          <NegotiationPanel budget={budget} useCase={useCase} ownedIds={ownedIds} />
        </>
      )}
    </div>
  );
}
