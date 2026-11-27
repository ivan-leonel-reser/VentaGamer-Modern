import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { checkIntegrity, createBackup, listBackups, totalBackupBytes } from "../features/maintenance/maintenance.api";
import type { IntegrityReport } from "../features/maintenance/maintenance.types";
import { useAuthStore } from "../features/auth/auth.store";
import { toErrorMessage } from "../lib/errors";
import { formatBytes, formatDate, formatDateTime, formatNumber, formatTime } from "../lib/format";
import { queryKeys } from "../lib/queryKeys";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { Spinner } from "../components/ui/Spinner";
import { StatTile } from "../components/ui/StatTile";
import { useToast } from "../components/ui/toastContext";

export function MaintenancePage() {
  // El guard (backup.manage | integrity.check) lo hace <RequirePermission>.
  // Aca los permisos solo deciden QUE panel se muestra (bug M3).
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [error, setError] = useState<string | null>(null);
  const [integrityReport, setIntegrityReport] = useState<IntegrityReport | null>(null);

  const canBackup = hasPermission("backup.manage");
  const canIntegrity = hasPermission("integrity.check");

  const backupsQ = useQuery({
    queryKey: queryKeys.maintenance.backups(),
    queryFn: listBackups,
    enabled: canBackup,
  });

  const createBackupMut = useMutation({
    mutationFn: createBackup,
    onSuccess: (backup) => {
      void qc.invalidateQueries({ queryKey: queryKeys.maintenance.backups() });
      setError(null);
      toast.success(t("maintenance.backup.created", { file: backup.fileName }));
    },
    onError: (err) => setError(toErrorMessage(err)),
  });

  const checkIntegrityMut = useMutation({
    mutationFn: checkIntegrity,
    onSuccess: (report) => {
      setIntegrityReport(report);
      setError(null);
      if (report.mismatches === 0)
        toast.success(t("maintenance.integrity.okToast", { count: report.totalRowsChecked }));
      else toast.error(t("maintenance.integrity.mismatchToast", { count: report.mismatches }));
    },
    onError: (err) => setError(toErrorMessage(err)),
  });

  const backups = backupsQ.data ?? [];
  const totalSize = totalBackupBytes(backupsQ.data);
  const lastBackup = backups[0];

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("maintenance.eyebrow")} title={t("maintenance.title")} subtitle={t("maintenance.subtitle")} />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {canBackup && (
        <Panel padding="lg" className="space-y-4" aria-labelledby="maintenance-backups">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <h2 id="maintenance-backups" className="h-display text-2xl">
              {t("maintenance.backup.title")}
            </h2>
            <Button
              variant="primary"
              loading={createBackupMut.isPending}
              loadingLabel={t("maintenance.backup.creating")}
              onClick={() => createBackupMut.mutate()}
            >
              {t("maintenance.backup.create")}
            </Button>
          </div>

          {backupsQ.isLoading && <Spinner label={t("maintenance.backup.loading")} />}

          {backupsQ.isError && <ErrorBanner error={backupsQ.error} onRetry={() => void backupsQ.refetch()} />}

          {backups.length > 0 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <StatTile label={t("maintenance.backup.count")} value={formatNumber(backups.length)} />
                <StatTile label={t("maintenance.backup.totalSize")} value={formatBytes(totalSize)} tone="magenta" />
                <StatTile
                  label={t("maintenance.backup.last")}
                  value={formatDate(lastBackup?.createdAtUtc)}
                  tone="green"
                  hint={formatTime(lastBackup?.createdAtUtc)}
                />
              </div>

              <Panel padding="none" className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="table-cyber">
                    <caption className="sr-only">{t("maintenance.backup.caption")}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{t("maintenance.backup.colFile")}</th>
                        <th scope="col" className="text-right">
                          {t("maintenance.backup.colSize")}
                        </th>
                        <th scope="col">{t("orders.date")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {backups.map((b) => (
                        <tr key={b.filePath}>
                          <td className="font-mono text-xs text-neon-cyan break-all">{b.fileName}</td>
                          <td className="text-right font-mono text-xs">{formatBytes(b.sizeBytes)}</td>
                          <td className="font-mono text-xs text-fg-muted whitespace-nowrap">
                            {formatDateTime(b.createdAtUtc)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </>
          )}

          {backupsQ.data && backups.length === 0 && (
            <p className="text-sm text-fg-muted">{t("maintenance.backup.empty")}</p>
          )}
        </Panel>
      )}

      {canIntegrity && (
        <Panel padding="lg" className="space-y-4" aria-labelledby="maintenance-integrity">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 id="maintenance-integrity" className="h-display text-2xl">
                {t("maintenance.integrity.title")}
              </h2>
              <p className="text-fg-muted text-sm">{t("maintenance.integrity.description")}</p>
            </div>
            <Button
              variant="magenta"
              loading={checkIntegrityMut.isPending}
              loadingLabel={t("maintenance.integrity.running")}
              onClick={() => checkIntegrityMut.mutate()}
            >
              {t("maintenance.integrity.run")}
            </Button>
          </div>

          <div aria-live="polite">
            {integrityReport ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <StatTile label={t("maintenance.integrity.rows")} value={formatNumber(integrityReport.totalRowsChecked)} />
                  <StatTile
                    label={t("maintenance.integrity.mismatches")}
                    value={formatNumber(integrityReport.mismatches)}
                    tone={integrityReport.mismatches === 0 ? "green" : "red"}
                  />
                  <StatTile
                    label={t("maintenance.integrity.computed")}
                    value={formatTime(integrityReport.computedAtUtc)}
                    tone="magenta"
                    hint={formatDate(integrityReport.computedAtUtc)}
                  />
                </div>

                {integrityReport.mismatches === 0 ? (
                  <p className="border border-neon-green/40 bg-neon-green/5 px-4 py-3 text-sm text-neon-green flex items-center gap-3">
                    <span className="text-lg" aria-hidden>
                      ✓
                    </span>
                    {t("maintenance.integrity.ok")}
                  </p>
                ) : (
                  <Panel padding="md">
                    <h3 className="font-mono text-xs uppercase tracking-widest2 text-neon-red mb-2">
                      {t("maintenance.integrity.findings")}
                    </h3>
                    <ul className="space-y-1 font-mono text-xs">
                      {integrityReport.findings.map((f, i) => (
                        <li key={`${f.table}-${f.rowId}-${i}`} className="text-neon-red">
                          <Chip tone="red" className="mr-2">
                            {f.table}
                          </Chip>
                          {t("maintenance.integrity.row", { id: f.rowId })} — {f.reason}
                        </li>
                      ))}
                    </ul>
                  </Panel>
                )}
              </div>
            ) : (
              <p className="text-sm text-fg-muted">{t("maintenance.integrity.idle")}</p>
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}
