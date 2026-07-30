import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { getAllOrders } from "../features/cart/cart.api";
import { useDownloadPdf } from "../features/orders/useDownloadPdf";
import { useAutoRefreshInterval } from "../features/preferences/preferences.store";
import { formatDateTime, formatPrice } from "../lib/format";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { Field } from "../components/ui/Field";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { Spinner } from "../components/ui/Spinner";
import { StatTile } from "../components/ui/StatTile";

export function AdminOrdersPage() {
  // Guard de `orders.read.all` en <RequirePermission> (App.tsx): sin
  // early-return antes de los hooks (bug M3).
  const [filter, setFilter] = useState("");
  const applied = useDebouncedValue(filter.trim(), 350);
  const refetchInterval = useAutoRefreshInterval();
  const pdf = useDownloadPdf();

  const ordersQ = useQuery({
    queryKey: ["admin-orders", applied],
    queryFn: () => getAllOrders(applied || undefined),
    placeholderData: (prev) => prev,
    refetchInterval,
  });

  const orders = ordersQ.data ?? [];
  const total = orders.reduce((s, o) => s + o.total, 0);
  const totalItems = orders.reduce(
    (s, o) => s + o.items.reduce((s2, i) => s2 + i.quantity, 0),
    0
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="// PEDIDOS_GLOBAL"
        title="Todos los pedidos"
        subtitle="Vista global de transacciones del arcade"
      />

      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => e.preventDefault()}
      >
        <Field label="Filtrar por usuario" className="flex-1 min-w-[260px]">
          <input
            type="search"
            placeholder="player.handle"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="input font-mono"
          />
        </Field>
        {filter && (
          <Button variant="ghost" type="button" onClick={() => setFilter("")}>
            Limpiar
          </Button>
        )}
      </form>

      {ordersQ.isLoading && (
        <div className="py-16 flex justify-center">
          <Spinner label="cargando_pedidos" />
        </div>
      )}

      {/* Mejora 1.6: antes solo había isLoading y data — el error no se veía. */}
      {ordersQ.isError && (
        <EmptyState
          icon="⚠"
          title="No se pudieron cargar los pedidos"
          description="El servidor rechazó la consulta o no respondió."
          action={
            <Button variant="primary" onClick={() => ordersQ.refetch()}>
              ↻ Reintentar
            </Button>
          }
        />
      )}

      {ordersQ.data && orders.length === 0 && (
        <EmptyState
          icon="∅"
          title="Sin pedidos"
          description={
            applied
              ? `No hay pedidos para "${applied}".`
              : "Todavía no se registraron compras."
          }
        />
      )}

      {orders.length > 0 && (
        <>
          <div className="grid grid-cols-3 gap-3">
            <StatTile label="Pedidos" value={orders.length} />
            <StatTile label="Items" value={totalItems} tone="magenta" />
            <StatTile label="Volumen total" value={formatPrice(total)} tone="green" />
          </div>

          <Panel padding="none" className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="table-cyber">
                <thead>
                  <tr>
                    <th>N° Orden</th>
                    <th>Cliente</th>
                    <th>Fecha</th>
                    <th className="text-center">Items</th>
                    <th className="text-right">Total</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td className="font-mono text-xs text-neon-cyan">{o.orderNumber}</td>
                      <td className="font-display font-semibold">{o.customerUsername}</td>
                      <td className="font-mono text-xs whitespace-nowrap">
                        {formatDateTime(o.placedAtUtc)}
                      </td>
                      <td className="text-center font-mono">
                        {o.items.reduce((s, i) => s + i.quantity, 0)}
                      </td>
                      <td className="text-right font-display font-bold text-neon-cyan">
                        {formatPrice(o.total)}
                      </td>
                      <td className="text-right whitespace-nowrap">
                        <Link
                          to={`/orders/${o.id}`}
                          className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan hover:text-glow-cyan mr-3"
                        >
                          [ver]
                        </Link>
                        <button
                          type="button"
                          disabled={pdf.isPendingFor(o.id)}
                          onClick={() => pdf.download(o.id)}
                          className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-magenta hover:text-glow-magenta disabled:opacity-40"
                        >
                          [{pdf.isPendingFor(o.id) ? "..." : "pdf"}]
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
