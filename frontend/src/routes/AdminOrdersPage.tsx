import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { getAllOrders } from "../features/cart/cart.api";
import { useDownloadPdf } from "../features/orders/useDownloadPdf";
import { ORDER_STATUSES } from "../features/cart/cart.types";
import type { Order, OrderStatus } from "../features/cart/cart.types";
import { OrderStatusBadge } from "../features/orders/OrderStatusBadge";
import { LINK_TARGET, availableTransitions } from "../features/orders/orderStatus";
import type { TransitionLink } from "../features/orders/orderStatus";
import { useChangeOrderStatus } from "../features/orders/useChangeOrderStatus";
import { useConfirm } from "../components/ui/confirmContext";
import { Pagination } from "../components/ui/Pagination";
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

const PAGE_SIZE = 20;

export function AdminOrdersPage() {
  const { t } = useTranslation();
  // Guard de `orders.read.all` en <RequirePermission> (router): sin
  // early-return antes de los hooks (bug M3).
  const [filter, setFilter] = useState("");
  const applied = useDebouncedValue(filter.trim(), 350);
  const refetchInterval = useAutoRefreshInterval();
  const pdf = useDownloadPdf();
  const statusMut = useChangeOrderStatus();
  const confirm = useConfirm();
  const [status, setStatus] = useState<OrderStatus | "">("");

  // Pagina atada a los filtros: al cambiarlos vuelve sola a 1 (sin efecto).
  const filterKey = `${applied}|${status}`;
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;

  const ordersQ = useQuery({
    queryKey: queryKeys.orders.admin({ username: applied, status, page }),
    queryFn: () => getAllOrders({ username: applied, status: status || undefined, page, pageSize: PAGE_SIZE }),
    placeholderData: (prev) => prev,
    refetchInterval,
  });

  async function runTransition(order: Order, rel: TransitionLink) {
    if (statusMut.isPending) return;
    if (rel === "cancel") {
      const ok = await confirm({
        title: t("orders.cancel.title"),
        resource: order.orderNumber,
        message: t("orders.cancel.message"),
        confirmLabel: t("orders.cancel.confirm"),
        variant: "danger",
      });
      if (!ok) return;
    }
    statusMut.change({ order, to: LINK_TARGET[rel] });
  }

  const orders = ordersQ.data?.items ?? [];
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
        <Field label={t("orders.statusLabel")} className="min-w-[180px]">
          <select value={status} onChange={(e) => setStatus(e.target.value as OrderStatus | "")} className="input">
            <option value="">{t("common.all")}</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`orders.status.${s}`)}
              </option>
            ))}
          </select>
        </Field>
        {(filter || status) && (
          <Button
            variant="ghost"
            type="button"
            onClick={() => {
              setFilter("");
              setStatus("");
            }}
          >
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
          description={
            applied || status ? t("adminOrders.emptyFiltered", { filter: applied || t(`orders.status.${status}`) }) : t("adminOrders.emptyDescription")
          }
        />
      )}

      {orders.length > 0 && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <StatTile
              label={t("adminOrders.statOrders")}
              value={formatNumber(ordersQ.data?.totalItems ?? orders.length)}
            />
            <StatTile label={t("orders.units")} value={formatNumber(totalUnits)} tone="magenta" />
            <StatTile
              label={t("adminOrders.statVolume")}
              value={formatPrice(total)}
              tone="green"
              hint={t("adminProducts.stats.thisPage")}
            />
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
                    <th scope="col">{t("orders.statusLabel")}</th>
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
                        <td>
                          <OrderStatusBadge status={o.status} />
                        </td>
                        <td className="text-center font-mono">{o.items.reduce((s, i) => s + i.quantity, 0)}</td>
                        <td className="text-right font-display font-bold text-neon-cyan">{formatPrice(o.total)}</td>
                        <td className="text-right whitespace-nowrap">
                          {availableTransitions(o).map((rel) => (
                            <button
                              key={rel}
                              type="button"
                              disabled={statusMut.isPending}
                              aria-busy={statusMut.isPendingFor(o.id) || undefined}
                              onClick={() => void runTransition(o, rel)}
                              aria-label={t(`orders.actions.${rel}Aria`, { number: o.orderNumber })}
                              className={`min-h-[24px] py-1 mr-3 font-mono text-[0.7rem] uppercase tracking-widest2 disabled:opacity-40 ${
                                rel === "cancel" ? "text-neon-red" : "text-neon-green"
                              }`}
                            >
                              [{t(`orders.actions.${rel}`)}]
                            </button>
                          ))}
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

          <Pagination
            page={page}
            totalPages={ordersQ.data?.totalPages ?? 1}
            disabled={ordersQ.isFetching}
            onPageChange={(next) => setPageState({ key: filterKey, page: next })}
          />
        </>
      )}
    </div>
  );
}
