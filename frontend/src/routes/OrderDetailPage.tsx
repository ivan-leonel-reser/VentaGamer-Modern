import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { addItem, getOrder } from "../features/cart/cart.api";
import type { Order } from "../features/cart/cart.types";
import { useDownloadPdf } from "../features/orders/useDownloadPdf";
import { useAuthStore } from "../features/auth/auth.store";
import { toErrorMessage } from "../lib/errors";
import { formatDateTime, formatPrice } from "../lib/format";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { Spinner } from "../components/ui/Spinner";
import { useToast } from "../components/ui/toastContext";

/** Flag que manda el checkout con `navigate(..., { state })` (mejora 1.3). */
type OrderLocationState = { justPurchased?: boolean } | null;

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const orderId = Number(id);
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const pdf = useDownloadPdf();

  const justPurchased = (location.state as OrderLocationState)?.justPurchased === true;

  const orderQ = useQuery({
    queryKey: ["order", orderId],
    queryFn: () => getOrder(orderId),
    enabled: Number.isFinite(orderId) && orderId > 0,
  });

  /**
   * Mejora 6.4: re-comprar. Secuencial a propósito — el backend suma cantidades
   * por producto y una ráfaga en paralelo puede pisarse. Resumimos al final en
   * un solo toast en vez de disparar N notificaciones.
   */
  const rebuyMut = useMutation({
    mutationFn: async (order: Order) => {
      const failed: string[] = [];
      for (const item of order.items) {
        try {
          await addItem(item.productId, item.quantity);
        } catch {
          failed.push(item.productTitle);
        }
      }
      return { total: order.items.length, failed };
    },
    onSuccess: ({ total, failed }) => {
      queryClient.invalidateQueries({ queryKey: ["cart"] });
      const added = total - failed.length;
      if (failed.length === 0) {
        toast.success(`${added} ${added === 1 ? "item agregado" : "items agregados"}`, {
          title: "CARRITO",
        });
      } else if (added === 0) {
        toast.error("Ningún item pudo agregarse (sin stock o fuera de catálogo)", {
          title: "CARRITO",
        });
      } else {
        toast.info(`${added} agregados · ${failed.length} sin stock: ${failed.join(", ")}`, {
          title: "CARRITO",
        });
      }
      if (added > 0) navigate("/cart");
    },
    onError: (err) => toast.error(toErrorMessage(err), { title: "CARRITO" }),
  });

  if (orderQ.isLoading)
    return (
      <div className="py-16 flex justify-center">
        <Spinner label="cargando_orden" />
      </div>
    );

  if (!orderQ.data)
    return (
      <EmptyState
        icon="⊘"
        title="Orden no encontrada"
        description="O bien no existe, o no tenés permisos para verla."
        action={
          <Link to="/orders" className="btn btn-ghost">
            ← Mis pedidos
          </Link>
        }
      />
    );

  const order = orderQ.data;
  const totalItems = order.items.reduce((s, i) => s + i.quantity, 0);
  const canRebuy = hasPermission("cart.use");

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {justPurchased ? (
        <Panel corners glow padding="lg" className="relative overflow-hidden text-center">
          <div
            aria-hidden
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(ellipse at center, rgb(var(--neon-green-rgb) / 0.18) 0%, transparent 60%)",
            }}
          />
          <div className="relative">
            <div className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-green animate-glow-pulse mb-2">
              [✓] TRANSACTION_CONFIRMED
            </div>
            <h1 className="font-display font-black uppercase text-4xl md:text-5xl">
              ¡COMPRA <span className="text-neon-green text-glow-cyan">CONFIRMADA</span>!
            </h1>
            <p className="text-fg-muted mt-2 font-mono text-sm">
              ORDER · {order.orderNumber}
            </p>
          </div>
        </Panel>
      ) : (
        /* Entrando desde el historial no hay nada que festejar: header normal. */
        <PageHeader
          eyebrow="// DETALLE_DE_ORDEN"
          title={`Orden #${order.id}`}
          subtitle={`${order.orderNumber} · ${formatDateTime(order.placedAtUtc)}`}
        />
      )}

      <div className="grid md:grid-cols-3 gap-3">
        <Panel padding="sm" className="px-4 py-3">
          <div className="label">Cliente</div>
          <div className="font-display font-semibold">{order.customerUsername}</div>
        </Panel>
        <Panel padding="sm" className="px-4 py-3">
          <div className="label">Fecha</div>
          <div className="font-mono text-sm">{formatDateTime(order.placedAtUtc)}</div>
        </Panel>
        <Panel padding="sm" className="px-4 py-3">
          <div className="label">Items</div>
          <div className="font-display font-semibold">
            {totalItems}{" "}
            <span className="text-fg-muted text-sm font-normal">unidades</span>
          </div>
        </Panel>
      </div>

      <Panel padding="none" className="overflow-hidden">
        <div className="px-5 py-3 border-b border-line bg-ink-700/40">
          <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan">
            // DETALLE_DE_LOOT
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="table-cyber">
            <thead>
              <tr>
                <th>Producto</th>
                <th className="text-right">P. Unit</th>
                <th className="text-center">Cant</th>
                <th className="text-right">Subtotal</th>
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
                    <div className="font-mono text-xs text-fg-dim">
                      SKU.{it.productId.toString().padStart(5, "0")}
                    </div>
                  </td>
                  <td className="text-right font-mono">{formatPrice(it.unitPrice)}</td>
                  <td className="text-center">
                    <Chip tone="muted">×{it.quantity}</Chip>
                  </td>
                  <td className="text-right font-display font-semibold text-neon-cyan">
                    {formatPrice(it.lineTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-5 py-4 border-t border-line bg-ink-900/40 flex items-center justify-between">
          <span className="font-display font-semibold tracking-widest2 uppercase text-fg-muted">
            Total
          </span>
          <span className="font-display font-black text-3xl text-neon-cyan text-glow-cyan">
            {formatPrice(order.total)}
          </span>
        </div>
      </Panel>

      <div className="flex flex-wrap gap-3 justify-end">
        <Link to="/orders" className="btn btn-ghost">
          ← Mis pedidos
        </Link>
        {canRebuy && (
          <Button
            variant="ghost"
            loading={rebuyMut.isPending}
            onClick={() => rebuyMut.mutate(order)}
          >
            ↻ Volver a comprar
          </Button>
        )}
        <Button
          variant="primary"
          loading={pdf.isPending}
          onClick={() => pdf.download(order.id)}
        >
          ⬇ Descargar PDF
        </Button>
      </div>
    </div>
  );
}
