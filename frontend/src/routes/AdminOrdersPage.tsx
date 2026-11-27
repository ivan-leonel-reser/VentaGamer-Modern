import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { getAllOrders } from "../features/cart/cart.api";
import { useDownloadPdf } from "../features/orders/useDownloadPdf";
import { useAutoRefreshInterval } from "../features/preferences/preferences.store";
import { formatDateTime, formatNumber, formatPrice } from "../lib/format";
import { queryKeys } from "../lib/queryKeys";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { Field } from "../components/ui/Field";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { Spinner } from "../components/ui/Spinner";
import { StatTile } from "../components/ui/StatTile";

export function AdminOrdersPage() {
  const { t } = useTranslation();
  // Guard de `orders.read.all` en <RequirePermission> (router): sin
  // early-return antes de los hooks (bug M3).
  const [filter, setFilter] = useState("");
  const applied = useDebouncedValue(filter.trim(), 350);
  const refetchInterval = useAutoRefreshInterval();
  const pdf = useDownloadPdf();

  const ordersQ = useQuery({
    queryKey: queryKeys.orders.admin(applied),
    queryFn: () => getAllOrders(applied || undefined),
    placeholderData: (prev) => prev,
    refetchInterval,
  });

  const orders = ordersQ.data ?? [];
  const total = orders.reduce((s, o) => s + o.total, 0);
  const totalUnits = orders.reduce((s, o) => s + o.items.reduce((s2, i) => s2 + i.quantity, 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("adminOrders.eyebrow")} title={t("adminOrders.title")} subtitle={t("adminOrders.subtitle")} />

      <form role="search" className="flex flex-wrap items-end gap-3" onSubmit={(e) => e.preventDefault()}>
        <Field label={t("adminOrders.filterLabel")} className="flex-1 min-w-[min(260px,100%)]">
          <input
            type="search"
            placeholder={t("adminOrders.filterPlaceholder")}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="input font-mono"
            autoComplete="off"
          />
        </Field>
        {filter && (
          <Button variant="ghost" type="button" onClick={() => setFilter("")}>
            {t("common.clear")}
          </Button>
        )}
      </form>

      {ordersQ.isLoading && (
        <div className="py-16 flex justify-center">
          <Spinner label={t("adminOrders.loading")} />
        </div>
      )}

      {/* Mejora 1.6: antes solo habia isLoading y data — el error no se veia. */}
      {ordersQ.isError && (
        <EmptyState
          icon="⚠"
          headingLevel={2}
          title={t("adminOrders.errorTitle")}
          description={t("adminOrders.errorDescription")}
          action={
            <Button variant="primary" onClick={() => void ordersQ.refetch()}>
              <span aria-hidden>↻</span> {t("common.retry")}
            </Button>
          }
        />
      )}

      {ordersQ.data && orders.length === 0 && (
        <EmptyState
          icon="∅"
          headingLevel={2}
          title={t("adminOrders.emptyTitle")}
          description={applied ? t("adminOrders.emptyFiltered", { filter: applied }) : t("adminOrders.emptyDescription")}
        />
      )}

      {orders.length > 0 && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <StatTile label={t("adminOrders.statOrders")} value={formatNumber(orders.length)} />
            <StatTile label={t("orders.units")} value={formatNumber(totalUnits)} tone="magenta" />
            <StatTile label={t("adminOrders.statVolume")} value={formatPrice(total)} tone="green" />
          </div>

          <Panel padding="none" className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="table-cyber">
                <caption className="sr-only">{t("adminOrders.caption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("adminOrders.colNumber")}</th>
                    <th scope="col">{t("orders.customer")}</th>
                    <th scope="col">{t("orders.date")}</th>
                    <th scope="col" className="text-center">
                      {t("orders.units")}
                    </th>
                    <th scope="col" className="text-right">
                      {t("cart.total")}
                    </th>
                    <th scope="col">
                      <span className="sr-only">{t("adminOrders.colActions")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => {
                    const downloading = pdf.isPendingFor(o.id);
                    return (
                      <tr key={o.id}>
                        <td className="font-mono text-xs text-neon-cyan">{o.orderNumber}</td>
                        <td className="font-display font-semibold">{o.customerUsername}</td>
                        <td className="font-mono text-xs whitespace-nowrap">{formatDateTime(o.placedAtUtc)}</td>
                        <td className="text-center font-mono">{o.items.reduce((s, i) => s + i.quantity, 0)}</td>
                        <td className="text-right font-display font-bold text-neon-cyan">{formatPrice(o.total)}</td>
                        <td className="text-right whitespace-nowrap">
                          <Link
                            to={`/orders/${o.id}`}
                            className="inline-block min-h-[24px] py-1 font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-cyan hover:text-glow-cyan mr-3"
                            aria-label={t("adminOrders.viewAria", { number: o.orderNumber })}
                          >
                            [{t("orders.view")}]
                          </Link>
                          <button
                            type="button"
                            disabled={downloading}
                            aria-busy={downloading || undefined}
                            onClick={() => pdf.download(o.id)}
                            className="min-h-[24px] py-1 font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-magenta hover:text-glow-magenta disabled:opacity-40"
                            aria-label={t("adminOrders.pdfAria", { number: o.orderNumber })}
                          >
                            [{downloading ? "…" : "PDF"}]
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
