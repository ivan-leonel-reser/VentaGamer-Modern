import { useTranslation } from "react-i18next";
import { Chip } from "../../components/ui/Chip";
import { formatDateTime } from "../../lib/format";
import type { OrderStatus, OrderStatusChange } from "../cart/cart.types";
import { STATUS_TONE } from "./orderStatus";

export function OrderStatusBadge({ status }: { status: OrderStatus | undefined }) {
  const { t } = useTranslation();
  if (!status) return null;
  return (
    <Chip tone={STATUS_TONE[status]}>
      <span className="sr-only">{t("orders.statusLabel")}: </span>
      {t(`orders.status.${status}`)}
    </Chip>
  );
}

/** Linea de tiempo del historial de estados (mas viejo arriba). */
export function OrderTimeline({ history }: { history: OrderStatusChange[] }) {
  const { t } = useTranslation();
  if (history.length === 0) return null;
  return (
    <ol className="relative border-l border-line ml-2 space-y-4">
      {history.map((change, i) => (
        <li key={`${change.to}-${change.changedAtUtc}-${i}`} className="ml-4">
          <span
            aria-hidden
            className={`absolute -left-[5px] mt-1.5 w-2.5 h-2.5 rounded-full ${
              i === history.length - 1 ? "bg-neon-cyan shadow-glow-cyan" : "bg-fg-muted"
            }`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={change.to} />
            <time dateTime={change.changedAtUtc} className="font-mono text-xs text-fg-muted">
              {formatDateTime(change.changedAtUtc)}
            </time>
          </div>
          <p className="text-sm text-fg-muted mt-1">
            {change.from
              ? t("orders.timelineFrom", { from: t(`orders.status.${change.from}`) })
              : t("orders.timelineCreated")}
            {change.changedBy && ` · ${t("orders.timelineBy", { user: change.changedBy })}`}
          </p>
          {change.note && <p className="text-sm text-fg mt-1">«{change.note}»</p>}
        </li>
      ))}
    </ol>
  );
}
