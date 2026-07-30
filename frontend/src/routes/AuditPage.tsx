import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { classifyAuditEvent, searchAuditLogs } from "../features/audit/audit.api";
import { EMPTY_AUDIT_FILTERS } from "../features/audit/audit.types";
import type { AuditFilters } from "../features/audit/audit.types";
import { useAutoRefreshInterval } from "../features/preferences/preferences.store";
import { formatUtcStamp } from "../lib/format";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import { Field } from "../components/ui/Field";
import { PageHeader } from "../components/ui/PageHeader";
import { Pagination } from "../components/ui/Pagination";
import { Panel } from "../components/ui/Panel";
import { Spinner } from "../components/ui/Spinner";

const PAGE_SIZE = 30;

function hasAnyFilter(filters: AuditFilters): boolean {
  return Object.values(filters).some((v) => (v ?? "").trim().length > 0);
}

export function AuditPage() {
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_AUDIT_FILTERS);
  const [applied, setApplied] = useState<AuditFilters>(EMPTY_AUDIT_FILTERS);
  const [page, setPage] = useState(1);
  const refetchInterval = useAutoRefreshInterval();

  const auditQ = useQuery({
    queryKey: ["audit", { page, ...applied }],
    queryFn: () => searchAuditLogs({ ...applied, page, pageSize: PAGE_SIZE }),
    placeholderData: (prev) => prev,
    refetchInterval,
  });

  const setFilter = (key: keyof AuditFilters, value: string) =>
    setFilters((f) => ({ ...f, [key]: value }));

  function clear() {
    setFilters(EMPTY_AUDIT_FILTERS);
    setApplied(EMPTY_AUDIT_FILTERS);
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="// SYSLOG"
        title="Bitácora"
        subtitle="Cada operación crítica del sistema queda registrada automáticamente"
      />

      <Panel padding="md" className="space-y-3">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setApplied(filters);
          }}
        >
          <Field label="Usuario" className="flex-1 min-w-[180px]">
            <input
              value={filters.username ?? ""}
              onChange={(e) => setFilter("username", e.target.value)}
              className="input font-mono"
              placeholder="player.handle"
            />
          </Field>
          <Field label="Módulo" className="flex-1 min-w-[180px]">
            <input
              value={filters.module ?? ""}
              onChange={(e) => setFilter("module", e.target.value)}
              className="input font-mono"
              placeholder="Product · Role · AppUser..."
            />
          </Field>
          {/* Mejora 6.5: el backend ya aceptaba from/to; nadie los exponía. */}
          <Field label="Desde" className="min-w-[150px]">
            <input
              type="date"
              value={filters.from ?? ""}
              max={filters.to || undefined}
              onChange={(e) => setFilter("from", e.target.value)}
              className="input font-mono"
            />
          </Field>
          <Field label="Hasta" className="min-w-[150px]">
            <input
              type="date"
              value={filters.to ?? ""}
              min={filters.from || undefined}
              onChange={(e) => setFilter("to", e.target.value)}
              className="input font-mono"
            />
          </Field>
          <Button variant="primary" type="submit">
            ▶ Filtrar
          </Button>
          {hasAnyFilter(applied) && (
            <Button variant="ghost" type="button" onClick={clear}>
              Limpiar
            </Button>
          )}
        </form>
      </Panel>

      {auditQ.isLoading && (
        <div className="py-16 flex justify-center">
          <Spinner label="cargando_bitacora" />
        </div>
      )}

      {/* Mejora 1.6: antes un 403/500 dejaba la página en blanco bajo los filtros. */}
      {auditQ.isError && (
        <EmptyState
          icon="⚠"
          title="No se pudo leer la bitácora"
          description="El servidor rechazó la consulta o no respondió. Probá de nuevo."
          action={
            <Button variant="primary" onClick={() => auditQ.refetch()}>
              ↻ Reintentar
            </Button>
          }
        />
      )}

      {auditQ.data && (
        <>
          <div className="flex items-center justify-between font-mono text-xs uppercase tracking-widest2 text-fg-muted">
            <span>
              <span className="text-neon-cyan">{auditQ.data.totalItems}</span> eventos ·
              página {auditQ.data.page} / {Math.max(1, auditQ.data.totalPages)}
            </span>
            <span className="hidden md:inline">
              <span className="text-neon-green">●</span>{" "}
              {refetchInterval ? "auto-refresh on" : "stream live"}
            </span>
          </div>

          {auditQ.data.items.length === 0 ? (
            <EmptyState
              icon="∅"
              title="Sin eventos"
              description="No hay registros con los filtros aplicados."
            />
          ) : (
            <Panel padding="none" className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="table-cyber">
                  <thead>
                    <tr>
                      <th>Timestamp UTC</th>
                      <th>Usuario</th>
                      <th>Módulo</th>
                      <th>Evento</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditQ.data.items.map((log) => {
                      const style = classifyAuditEvent(log.message);
                      return (
                        <tr key={log.id}>
                          <td className="font-mono text-xs whitespace-nowrap text-fg-muted">
                            {/* Bug M6: el backend serializa sin `Z`; formatUtcStamp
                                lo asume UTC en vez de correrlo 3 horas. */}
                            {formatUtcStamp(log.eventUtc)}
                          </td>
                          <td className="font-mono text-xs">{log.username ?? "—"}</td>
                          <td className="whitespace-nowrap">
                            <Chip tone={style.tone}>
                              {style.label} · {log.module}
                            </Chip>
                          </td>
                          <td className="font-mono text-xs break-all text-fg">
                            {log.message}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          <Pagination
            page={page}
            totalPages={auditQ.data.totalPages}
            disabled={auditQ.isFetching}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}
