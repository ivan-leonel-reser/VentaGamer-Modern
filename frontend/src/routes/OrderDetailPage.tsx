import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { getOrder } from "../features/cart/cart.api";
import { useAddManyToCart } from "../features/cart/useAddToCart";
import { useDownloadPdf } from "../features/orders/useDownloadPdf";
import { OrderStatusBadge, OrderTimeline } from "../features/orders/OrderStatusBadge";
import { useChangeOrderStatus } from "../features/orders/useChangeOrderStatus";
import { useConfirm } from "../components/ui/confirmContext";
import { useAuthStore } from "../features/auth/auth.store";
import { useDocumentTitle } from "../lib/documentTitle";
import { formatDateTime, formatPrice } from "../lib/format";
import { queryKeys } from "../lib/queryKeys";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { Spinner } from "../components/ui/Spinner";

/** Flag que manda el checkout con `navigate(..., { state })` (mejora 1.3). */
type OrderLocationState = { justPurchased?: boolean } | null;

export function OrderDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const orderId = Number(id);
  const location = useLocation();
  const navigate = useNavigate();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const pdf = useDownloadPdf();
  const { addMany, isPending: rebuying } = useAddManyToCart();
  const statusMut = useChangeOrderStatus();
  const confirm = useConfirm();

  const justPurchased = (location.state as OrderLocationState)?.justPurchased === true;

  const orderQ = useQuery({
    queryKey: queryKeys.orders.detail(orderId),
    queryFn: () => getOrder(orderId),
    enabled: Number.isFinite(orderId) && orderId > 0,
  });

  useDocumentTitle(orderQ.data ? t("orders.detailTitle", { id: orderQ.data.id }) : null);

  if (orderQ.isLoading)
    return (
      <div className="py-16 flex justify-center">
        <Spinner label={t("orders.loadingDetail")} />
      </div>
    );

  if (!orderQ.data)
    return (
      <EmptyState
        icon="⊘"
        headingLevel={1}
        title={t("orders.notFoundTitle")}
        description={t("orders.notFoundDescription")}
        action={
          <Link to="/orders" className="btn btn-ghost">
            <span aria-hidden>←</span> {t("nav.myOrders")}
          </Link>
        }
      />
    );

  const order = orderQ.data;
  const totalUnits = order.items.reduce((s, i) => s + i.quantity, 0);
  const canRebuy = hasPermission("cart.use");
  const canCancel = !!order._links?.cancel;

  async function askCancel() {
    if (statusMut.isPending) return;
    const ok = await confirm({
      title: t("orders.cancel.title"),
      resource: order.orderNumber,
      message: t("orders.cancel.message"),
      confirmLabel: t("orders.cancel.confirm"),
      variant: "danger",
    });
    if (ok) statusMut.change({ order, to: "Cancelled", note: t("orders.cancel.note") });
  }

  /**
   * Mejora 6.4: volver a comprar. Secuencial (el backend suma cantidades por
   * producto y una rafaga en paralelo puede pisarse); el resultado parcial se
   * informa en un solo toast.
   */
  async function rebuy() {
    const result = await addMany(
      order.items.map((item) => ({ productId: item.productId, title: item.productTitle, quantity: item.quantity }))
    );
    if (result && result.added.length > 0 && result.failed.length === 0) navigate("/cart");
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {justPurchased ? (
        <Panel corners glow padding="lg" className="relative overflow-hidden text-center">
          <div
            aria-hidden
            className="absolute inset-0"
            style={{
              background: "radial-gradient(ellipse at center, rgb(var(--neon-green-rgb) / 0.18) 0%, transparent 60%)",
            }}
          />
          <div className="relative">
            <div
              aria-hidden
              className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-green animate-glow-pulse mb-2"
            >
              [✓] {t("orders.confirmedTag")}
            </div>
            <h1 className="font-display font-black uppercase text-4xl md:text-5xl">{t("orders.confirmedTitle")}</h1>
            <p className="text-fg-muted mt-2 font-mono text-sm">
              {t("orders.orderNumber", { number: order.orderNumber })}
            </p>
            <div className="mt-3 flex justify-center">
              <OrderStatusBadge status={order.status} />
            </div>
          </div>
        </Panel>
      ) : (
        /* Entrando desde el historial no hay nada que festejar: header normal. */
        <PageHeader
          eyebrow={t("orders.detailEyebrow")}
          title={t("orders.detailTitle", { id: order.id })}
          subtitle={`${order.orderNumber} · ${formatDateTime(order.placedAtUtc)}`}
          actions={<OrderStatusBadge status={order.status} />}
        />
      )}

      <dl className="grid md:grid-cols-3 gap-3">
        <Panel padding="sm" className="px-4 py-3">
          <dt className="label">{t("orders.customer")}</dt>
          <dd className="font-display font-semibold">{order.customerUsername}</dd>
        </Panel>
        <Panel padding="sm" className="px-4 py-3">
          <dt className="label">{t("orders.date")}</dt>
          <dd className="font-mono text-sm">{formatDateTime(order.placedAtUtc)}</dd>
        </Panel>
        <Panel padding="sm" className="px-4 py-3">
          <dt className="label">{t("orders.units")}</dt>
          <dd className="font-display font-semibold">{totalUnits}</dd>
        </Panel>
      </dl>

      <Panel padding="none" className="overflow-hidden">
        <div className="px-5 py-3 border-b border-line bg-ink-700/40">
          <h2 className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-cyan">{t("orders.itemsTitle")}</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="table-cyber">
            <caption className="sr-only">{t("orders.itemsCaption", { id: order.id })}</caption>
            <thead>
              <tr>
                <th scope="col">{t("orders.colProduct")}</th>
                <th scope="col" className="text-right">
                  {t("orders.colUnitPrice")}
                </th>
                <th scope="col" className="text-center">
                  {t("orders.colQuantity")}
                </th>
                <th scope="col" className="text-right">
                  {t("cart.rowSubtotal")}
                </th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((it) => (
                <tr key={it.productId}>
                  <td>
                    <Link
                      to={`/product/${it.productId}`}
                      className="font-display font-semibold hover:text-neon-cyan transition-colors"
                    >
                      {it.productTitle}
                    </Link>
                    <div className="font-mono text-xs text-fg-muted">SKU.{it.productId.toString().padStart(5, "0")}</div>
                  </td>
                  <td className="text-right font-mono">{formatPrice(it.unitPrice)}</td>
                  <td className="text-center">
                    <Chip tone="muted">×{it.quantity}</Chip>
                  </td>
                  <td className="text-right font-display font-semibold text-neon-cyan">{formatPrice(it.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-5 py-4 border-t border-line bg-ink-900/40 flex items-center justify-between">
          <span className="font-display font-semibold tracking-widest2 uppercase text-fg-muted">{t("cart.total")}</span>
          <span className="font-display font-black text-3xl text-neon-cyan text-glow-cyan">{formatPrice(order.total)}</span>
        </div>
      </Panel>

      {(order.statusHistory?.length ?? 0) > 0 && (
        <Panel padding="md" aria-labelledby="order-timeline">
          <h2 id="order-timeline" className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-cyan mb-4">
            {t("orders.timelineTitle")}
          </h2>
          <OrderTimeline history={order.statusHistory} />
        </Panel>
      )}

      <div className="flex flex-wrap gap-3 justify-end">
        <Link to="/orders" className="btn btn-ghost">
          <span aria-hidden>←</span> {t("nav.myOrders")}
        </Link>
        {canCancel && (
          <Button
            variant="danger"
            loading={statusMut.isPendingFor(order.id)}
            loadingLabel={t("common.processing")}
            onClick={() => void askCancel()}
          >
            {t("orders.cancel.button")}
          </Button>
        )}
        {canRebuy && (
          <Button variant="ghost" loading={rebuying} loadingLabel={t("build.addingAll")} onClick={() => void rebuy()}>
            <span aria-hidden>↻</span> {t("orders.rebuy")}
          </Button>
        )}
        <Button
          variant="primary"
          loading={pdf.isPending}
          loadingLabel={t("orders.downloadingPdf")}
          onClick={() => pdf.download(order.id)}
        >
          <span aria-hidden>⬇</span> {t("orders.downloadPdf")}
        </Button>
      </div>
    </div>
  );
}
