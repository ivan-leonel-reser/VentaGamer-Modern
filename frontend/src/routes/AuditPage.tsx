import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { classifyAuditEvent, searchAuditLogs } from "../features/audit/audit.api";
import { EMPTY_AUDIT_FILTERS } from "../features/audit/audit.types";
import type { AuditFilters } from "../features/audit/audit.types";
import { useAutoRefreshInterval } from "../features/preferences/preferences.store";
import { formatNumber, formatUtcStamp } from "../lib/format";
import { queryKeys } from "../lib/queryKeys";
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
  const { t } = useTranslation();
  const [filters, setFilters] = useState<AuditFilters>(EMPTY_AUDIT_FILTERS);
  const [applied, setApplied] = useState<AuditFilters>(EMPTY_AUDIT_FILTERS);
  const [page, setPage] = useState(1);
  const refetchInterval = useAutoRefreshInterval();

  const auditQ = useQuery({
    queryKey: queryKeys.audit.list({ page, ...applied }),
    queryFn: () => searchAuditLogs({ ...applied, page, pageSize: PAGE_SIZE }),
    placeholderData: (prev) => prev,
    refetchInterval,
  });

  const setFilter = (key: keyof AuditFilters, value: string) => setFilters((f) => ({ ...f, [key]: value }));

  function clear() {
    setFilters(EMPTY_AUDIT_FILTERS);
    setApplied(EMPTY_AUDIT_FILTERS);
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("audit.eyebrow")} title={t("audit.title")} subtitle={t("audit.subtitle")} />

      <Panel padding="md" className="space-y-3">
        <form
          role="search"
          aria-label={t("audit.filtersLabel")}
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setApplied(filters);
          }}
        >
          <Field label={t("audit.fields.user")} className="flex-1 min-w-[min(180px,100%)]">
            <input
              value={filters.username ?? ""}
              onChange={(e) => setFilter("username", e.target.value)}
              className="input font-mono"
              autoComplete="off"
            />
          </Field>
          <Field label={t("audit.fields.module")} hint={t("audit.moduleHint")} className="flex-1 min-w-[min(180px,100%)]">
            <input
              value={filters.module ?? ""}
              onChange={(e) => setFilter("module", e.target.value)}
              className="input font-mono"
              autoComplete="off"
            />
          </Field>
          <Field label={t("audit.fields.from")} className="min-w-[150px]">
            <input
              type="date"
              value={filters.from ?? ""}
              max={filters.to || undefined}
              onChange={(e) => setFilter("from", e.target.value)}
              className="input font-mono"
            />
          </Field>
          <Field label={t("audit.fields.to")} className="min-w-[150px]">
            <input
              type="date"
              value={filters.to ?? ""}
              min={filters.from || undefined}
              onChange={(e) => setFilter("to", e.target.value)}
              className="input font-mono"
            />
          </Field>
          <Button variant="primary" type="submit">
            {t("audit.filter")}
          </Button>
          {hasAnyFilter(applied) && (
            <Button variant="ghost" type="button" onClick={clear}>
              {t("common.clear")}
            </Button>
          )}
        </form>
      </Panel>

      {auditQ.isLoading && (
        <div className="py-16 flex justify-center">
          <Spinner label={t("audit.loading")} />
        </div>
      )}

      {auditQ.isError && (
        <EmptyState
          icon="⚠"
          headingLevel={2}
          title={t("audit.errorTitle")}
          description={t("audit.errorDescription")}
          action={
            <Button variant="primary" onClick={() => void auditQ.refetch()}>
              <span aria-hidden>↻</span> {t("common.retry")}
            </Button>
          }
        />
      )}

      {auditQ.data && (
        <>
          <p className="font-mono text-xs uppercase tracking-widest2 text-fg-muted" aria-live="polite">
            {t("audit.summary", {
              count: auditQ.data.totalItems,
              total: formatNumber(auditQ.data.totalItems),
              page: auditQ.data.page,
              pages: Math.max(1, auditQ.data.totalPages),
            })}
            {refetchInterval ? ` · ${t("audit.autoRefresh")}` : ""}
          </p>

          {auditQ.data.items.length === 0 ? (
            <EmptyState icon="∅" headingLevel={2} title={t("audit.emptyTitle")} description={t("audit.emptyDescription")} />
          ) : (
            <Panel padding="none" className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="table-cyber">
                  <caption className="sr-only">{t("audit.caption")}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("audit.cols.date")}</th>
                      <th scope="col">{t("audit.fields.user")}</th>
                      <th scope="col">{t("audit.fields.module")}</th>
                      <th scope="col">{t("audit.cols.event")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditQ.data.items.map((log) => {
                      const style = classifyAuditEvent(log.message);
                      return (
                        <tr key={log.id}>
                          <td className="font-mono text-xs whitespace-nowrap text-fg-muted">
                            {/* Bug M6: el backend serializa sin `Z`; formatUtcStamp lo asume UTC. */}
                            {formatUtcStamp(log.eventUtc)}
                          </td>
                          <td className="font-mono text-xs">{log.username ?? "—"}</td>
                          <td className="whitespace-nowrap">
                            <Chip tone={style.tone}>
                              {t(`audit.kinds.${style.kind}`)} · {log.module}
                            </Chip>
                          </td>
                          <td className="font-mono text-xs break-all text-fg">{log.message}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          <Pagination page={page} totalPages={auditQ.data.totalPages} disabled={auditQ.isFetching} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}
