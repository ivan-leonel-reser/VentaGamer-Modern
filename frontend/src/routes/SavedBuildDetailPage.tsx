import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { Spinner } from "../components/ui/Spinner";
import { StatTile } from "../components/ui/StatTile";
import { useConfirm } from "../components/ui/confirmContext";
import { useToast } from "../components/ui/toastContext";
import { useAuthStore } from "../features/auth/auth.store";
import { RuleList } from "../features/build/RuleList";
import {
  addBuildToCart,
  BUILD_NAME_MAX,
  cleanBuildName,
  deleteBuild,
  getBuild,
  normalizeBuildItems,
  updateBuild,
} from "../features/builds/builds.api";
import type { AddBuildToCartResult, BuildItemInput, SavedBuild } from "../features/builds/builds.api";
import { componentTypeLabel } from "../features/compatibility/componentTypes";
import { toApiError, toErrorMessage } from "../lib/errors";
import { formatDateTime, formatNumber, formatPrice } from "../lib/format";
import { queryKeys } from "../lib/queryKeys";

/** `/builds/:id` — detalle de un armado guardado: editar, verificar y pasar al carrito. */
export function SavedBuildDetailPage() {
  const { t } = useTranslation();
  const id = Number(useParams().id);
  const q = useQuery({
    queryKey: queryKeys.builds.detail(id),
    queryFn: () => getBuild(id),
    enabled: Number.isInteger(id) && id > 0,
  });

  if (q.isLoading)
    return (
      <div className="py-16 flex justify-center">
        <Spinner label={t("builds.loadingOne")} />
      </div>
    );
  if (!q.data) {
    const notFound = q.isError && toApiError(q.error).status === 404;
    return (
      <EmptyState
        icon="⚠"
        headingLevel={1}
        title={notFound || !q.isError ? t("builds.notFoundTitle") : t("builds.errorTitle")}
        description={notFound || !q.isError ? t("builds.notFoundDescription") : toErrorMessage(q.error)}
        action={
          <Link to="/builds" className="btn btn-primary">
            <span aria-hidden>←</span> {t("builds.back")}
          </Link>
        }
      />
    );
  }
  // `key`: al guardar, el servidor devuelve el armado nuevo y el editor arranca de cero.
  return <BuildEditor key={q.data.updatedAtUtc} build={q.data} />;
}

function BuildEditor({ build }: { build: SavedBuild }) {
  const { t } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canUseCart = !!user && hasPermission("cart.use");

  const [name, setName] = useState(build.name);
  const [quantities, setQuantities] = useState<Record<number, number>>(() =>
    Object.fromEntries(build.items.map((item) => [item.productId, item.quantity]))
  );
  const [cartResult, setCartResult] = useState<AddBuildToCartResult | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const items: BuildItemInput[] = normalizeBuildItems(
    build.items.map((item) => ({ productId: item.productId, quantity: quantities[item.productId] ?? 0 }))
  );
  const dirty =
    cleanBuildName(name) !== build.name ||
    build.items.some((item) => (quantities[item.productId] ?? 0) !== item.quantity);
  const validName = cleanBuildName(name).length > 0;

  const save = useMutation({
    mutationFn: () => updateBuild(build.id, { name: cleanBuildName(name), items }),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.builds.detail(build.id), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.builds.list() });
      toast.success(t("builds.saved", { name: updated.name }), { title: t("builds.toastTitle") });
    },
  });

  const remove = useMutation({
    mutationFn: () => deleteBuild(build.id),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: queryKeys.builds.detail(build.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.builds.list() });
      toast.success(t("builds.deleted", { name: build.name }), { title: t("builds.toastTitle") });
      navigate("/builds");
    },
    onError: (err) => toast.error(toErrorMessage(err), { title: t("builds.toastTitle") }),
  });

  const toCart = useMutation({
    mutationFn: () => addBuildToCart(build.id),
    onSuccess: (result) => {
      queryClient.setQueryData(queryKeys.cart(), result.cart);
      setCartResult(result);
    },
  });

  // El resultado (sobre todo si es parcial) se anuncia y recibe el foco.
  useEffect(() => {
    if (cartResult) resultRef.current?.focus();
  }, [cartResult]);

  async function onDelete() {
    const ok = await confirm({
      title: t("builds.deleteTitle"),
      message: t("builds.deleteMessage"),
      resource: build.name,
      confirmLabel: t("common.delete"),
      variant: "danger",
    });
    if (ok) remove.mutate();
  }

  const check = build.check;
  const titleById = new Map(build.items.map((item) => [item.productId, item.title]));
  const editedTotal = build.items.reduce((sum, item) => sum + item.unitPrice * (quantities[item.productId] ?? 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("builds.eyebrow")}
        title={build.name}
        subtitle={t("builds.detailSubtitle", {
          created: formatDateTime(build.createdAtUtc),
          updated: formatDateTime(build.updatedAtUtc),
        })}
        accent="magenta"
        actions={
          <Link to="/builds" className="btn btn-ghost btn-sm">
            <span aria-hidden>←</span> {t("builds.back")}
          </Link>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label={t("builds.total")} value={formatPrice(dirty ? editedTotal : build.total)} />
        <StatTile
          label={t("builds.verdict")}
          value={check.isCompatible ? t("builds.compatible") : t("builds.incompatible")}
          tone={check.isCompatible ? "green" : "red"}
        />
        <StatTile label={t("build.stats.power")} value={`${formatNumber(check.estimatedWatts)} W`} tone="magenta" />
        <StatTile label={t("build.stats.psu")} value={`${formatNumber(check.recommendedPsuWatts)} W`} />
      </div>

      <form
        aria-label={t("builds.editLabel")}
        onSubmit={(event) => {
          event.preventDefault();
          if (dirty && validName && items.length > 0) save.mutate();
        }}
        className="space-y-4"
      >
        <Panel padding="md" className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px]">
            <label htmlFor="build-name" className="label">
              {t("builds.fields.name")}
            </label>
            <input
              id="build-name"
              className="input"
              value={name}
              maxLength={BUILD_NAME_MAX}
              aria-invalid={!validName || undefined}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <Button
            type="submit"
            variant="primary"
            disabled={!dirty || !validName || items.length === 0}
            loading={save.isPending}
            loadingLabel={t("builds.saving")}
          >
            {t("builds.saveChanges")}
          </Button>
          <Button variant="danger" loading={remove.isPending} onClick={() => void onDelete()}>
            {t("common.delete")}
          </Button>
        </Panel>

        {save.isError && <ErrorBanner error={save.error} onDismiss={() => save.reset()} />}

        <Panel padding="none" className="overflow-hidden">
          <div className="px-4 py-3 border-b border-line bg-ink-700/40 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-cyan">
              {t("builds.itemsTitle", { count: build.items.length })}
            </h2>
            {canUseCart && (
              <Button
                variant="magenta"
                loading={toCart.isPending}
                loadingLabel={t("builds.toCartPending")}
                disabled={dirty}
                title={dirty ? t("builds.saveFirst") : undefined}
                onClick={() => {
                  setCartResult(null);
                  toCart.mutate();
                }}
              >
                <span aria-hidden>▶</span> {t("builds.toCart")}
              </Button>
            )}
          </div>
          <ul>
            {build.items.map((item) => {
              const qty = quantities[item.productId] ?? 0;
              return (
                <li
                  key={item.productId}
                  className={`flex flex-wrap items-center gap-3 px-4 py-3 border-b border-line/60 last:border-b-0 ${
                    qty === 0 ? "opacity-50" : ""
                  }`}
                >
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap gap-1.5">
                      <Chip tone="cyan">{item.category}</Chip>
                      {!item.isAvailable && <Chip tone="red">{t("builds.unavailable")}</Chip>}
                      {qty === 0 && <Chip tone="yellow">{t("builds.willRemove")}</Chip>}
                    </div>
                    <Link
                      to={`/product/${item.productId}`}
                      className="font-display font-semibold text-sm hover:text-neon-cyan transition-colors block mt-1"
                    >
                      {item.title}
                    </Link>
                    <p className="text-xs text-fg-muted">{t("builds.unitPrice", { price: formatPrice(item.unitPrice) })}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor={`qty-${item.productId}`} className="sr-only">
                      {t("builds.quantityOf", { title: item.title })}
                    </label>
                    <input
                      id={`qty-${item.productId}`}
                      type="number"
                      min={0}
                      max={99}
                      inputMode="numeric"
                      className="input !w-20 text-center"
                      value={qty}
                      onChange={(event) =>
                        setQuantities((prev) => ({
                          ...prev,
                          [item.productId]: Math.max(0, Math.min(99, Math.trunc(Number(event.target.value) || 0))),
                        }))
                      }
                    />
                  </div>
                  <div className="w-28 text-right font-display font-bold text-neon-cyan">
                    {formatPrice(item.unitPrice * qty)}
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      </form>

      {toCart.isError && (
        <ErrorBanner tag={t("builds.toCart")} error={toCart.error} onRetry={() => toCart.mutate()} />
      )}

      {cartResult && (
        <div
          ref={resultRef}
          tabIndex={-1}
          role="status"
          className={`border px-4 py-3 outline-none ${
            cartResult.failed.length === 0 ? "border-neon-green/50 bg-neon-green/5" : "border-neon-yellow/50 bg-neon-yellow/5"
          }`}
        >
          <p className={`font-display font-semibold ${cartResult.failed.length === 0 ? "text-neon-green" : "text-neon-yellow"}`}>
            {cartResult.failed.length === 0
              ? t("builds.cartAll", { count: cartResult.added.length })
              : t("builds.cartPartial", { added: cartResult.added.length, total: cartResult.added.length + cartResult.failed.length })}
          </p>
          {cartResult.failed.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm">
              {cartResult.failed.map((failure) => (
                <li key={failure.productId} className="flex flex-wrap gap-2">
                  <span className="font-semibold">{titleById.get(failure.productId) ?? `#${failure.productId}`}:</span>
                  <span className="text-fg-muted">{failure.message}</span>
                </li>
              ))}
            </ul>
          )}
          <Link to="/cart" className="btn btn-ghost btn-sm mt-3">
            {t("product.goToCart")} <span aria-hidden>→</span>
          </Link>
        </div>
      )}

      <section aria-labelledby="build-check-title" className="space-y-3">
        <h2 id="build-check-title" className="font-mono text-[0.7rem] uppercase tracking-widest2 text-fg-muted">
          {t("builds.checkTitle")}
        </h2>
        {check.summary && <p className="text-sm text-fg-muted">{check.summary}</p>}
        {check.missingTypes.length > 0 && (
          <ErrorBanner
            tag={t("build.incompleteTag")}
            message={t("build.budget.missing", {
              types: check.missingTypes.map((type) => componentTypeLabel(type)).join(" · "),
            })}
          />
        )}
        {check.conflicts.length > 0 && (
          <div className="border border-neon-red/50 bg-neon-red/5 px-4 py-3">
            <div className="font-mono text-[0.7rem] uppercase tracking-widest2 mb-1.5 text-neon-red">
              {t("builds.conflicts")}
            </div>
            <ul className="space-y-1 text-sm text-neon-red">
              {check.conflicts.map((conflict) => (
                <li key={conflict}>· {conflict}</li>
              ))}
            </ul>
          </div>
        )}
        <RuleList rules={check.violations} tone="red" title={t("build.violations")} />
        <RuleList rules={check.warnings} tone="yellow" title={t("build.warnings")} />
      </section>
    </div>
  );
}
