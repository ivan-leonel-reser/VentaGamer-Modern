import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { OrderStatusBadge } from "../features/orders/OrderStatusBadge";
import { Pagination } from "../components/ui/Pagination";
import { getMyOrders } from "../features/cart/cart.api";
import { formatDate, formatPrice } from "../lib/format";
import { queryKeys } from "../lib/queryKeys";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { Spinner } from "../components/ui/Spinner";

const PAGE_SIZE = 12;

export function MyOrdersPage() {
  const { t } = useTranslation();
  // La pagina vive en la URL: volver atras desde un pedido respeta la posicion.
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const ordersQ = useQuery({
    queryKey: queryKeys.orders.mine(page),
    queryFn: () => getMyOrders({ page, pageSize: PAGE_SIZE }),
    placeholderData: (prev) => prev,
  });
  const setPage = (next: number) =>
    setSearchParams(next > 1 ? { page: String(next) } : {}, { preventScrollReset: false });

  if (ordersQ.isLoading)
    return (
      <div className="py-16 flex justify-center">
        <Spinner label={t("orders.loadingList")} />
      </div>
    );
  if (!ordersQ.data)
    return (
      <EmptyState
        icon="⚠"
        headingLevel={1}
        title={t("orders.listErrorTitle")}
        description={t("orders.listErrorDescription")}
        action={
          <Button variant="primary" onClick={() => void ordersQ.refetch()}>
            <span aria-hidden>↻</span> {t("common.retry")}
          </Button>
        }
      />
    );

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={t("orders.eyebrow")}
        title={t("orders.title")}
        subtitle={
          ordersQ.data.totalItems > 0
            ? t("orders.subtitle", { count: ordersQ.data.totalItems })
            : t("orders.subtitleEmpty")
        }
      />

      {ordersQ.data.items.length === 0 ? (
        <EmptyState
          icon="∅"
          headingLevel={2}
          title={t("orders.emptyTitle")}
          description={t("orders.emptyDescription")}
          action={
            <Link to="/" className="btn btn-primary">
              <span aria-hidden>▶</span> {t("cart.browseCatalog")}
            </Link>
          }
        />
      ) : (
        <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 stagger">
          {ordersQ.data.items.map((o) => {
            const units = o.items.reduce((s, i) => s + i.quantity, 0);
            return (
              <li key={o.id}>
                <Link
                  to={`/orders/${o.id}`}
                  className="group block h-full"
                  aria-label={t("orders.cardAria", {
                    id: o.id,
                    date: formatDate(o.placedAtUtc),
                    total: formatPrice(o.total),
                    status: t(`orders.status.${o.status}`),
                  })}
                >
                  <Panel corners padding="md" className="h-full hover:panel-glow transition-all relative">
                    <div className="flex items-center justify-between">
                      <Chip tone="cyan">{t("orders.orderChip", { id: o.id })}</Chip>
                      <span
                        aria-hidden
                        className="font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-muted group-hover:text-neon-cyan"
                      >
                        {t("orders.view")} →
                      </span>
                    </div>

                    <div className="mt-3 font-mono text-sm text-neon-cyan break-all">{o.orderNumber}</div>
                    <div className="mt-2">
                      <OrderStatusBadge status={o.status} />
                    </div>

                    <dl className="mt-4 grid grid-cols-2 gap-2 text-xs font-mono">
                      <div>
                        <dt className="text-fg-muted uppercase tracking-widest2">{t("orders.date")}</dt>
                        <dd className="text-fg mt-0.5">{formatDate(o.placedAtUtc)}</dd>
                      </div>
                      <div>
                        <dt className="text-fg-muted uppercase tracking-widest2">{t("orders.units")}</dt>
                        <dd className="text-fg mt-0.5">{units}</dd>
                      </div>
                    </dl>

                    <div className="divider-neon my-4" />

                    <div>
                      <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-muted">
                        {t("cart.total")}
                      </div>
                      <div className="font-display font-bold text-2xl text-neon-cyan text-glow-cyan">
                        {formatPrice(o.total)}
                      </div>
                    </div>
                  </Panel>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <Pagination
        page={ordersQ.data.page}
        totalPages={ordersQ.data.totalPages}
        disabled={ordersQ.isFetching}
        onPageChange={setPage}
      />
    </div>
  );
}
