import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  checkIntegrity,
  createBackup,
  listBackups,
  maintenanceKeys,
  totalBackupBytes,
} from "../features/maintenance/maintenance.api";
import type { IntegrityReport } from "../features/maintenance/maintenance.types";
import { useAuthStore } from "../features/auth/auth.store";
import { toErrorMessage } from "../lib/errors";
import { formatBytes, formatDate, formatDateTime, formatTime } from "../lib/format";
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
  // Acá los permisos solo deciden QUÉ panel se muestra — nunca un early-return
  // antes de los hooks (bug M3).
  const qc = useQueryClient();
  const toast = useToast();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [error, setError] = useState<string | null>(null);
  const [integrityReport, setIntegrityReport] = useState<IntegrityReport | null>(null);

  const canBackup = hasPermission("backup.manage");
  const canIntegrity = hasPermission("integrity.check");

  const backupsQ = useQuery({
    queryKey: maintenanceKeys.backups,
    queryFn: listBackups,
    enabled: canBackup,
  });

  const createBackupMut = useMutation({
    mutationFn: createBackup,
    onSuccess: (backup) => {
      qc.invalidateQueries({ queryKey: maintenanceKeys.backups });
      setError(null);
      toast.success(`Backup ${backup.fileName} generado`, { title: "MANTENIMIENTO" });
    },
    onError: (err) => setError(toErrorMessage(err)),
  });

  const checkIntegrityMut = useMutation({
    mutationFn: checkIntegrity,
    onSuccess: (report) => {
      setIntegrityReport(report);
      setError(null);
      if (report.mismatches === 0) {
        toast.success(`${report.totalRowsChecked} filas verificadas · sin alteraciones`, {
          title: "INTEGRIDAD",
        });
      } else {
        toast.error(`${report.mismatches} discrepancias detectadas`, {
          title: "INTEGRIDAD",
        });
      }
    },
    onError: (err) => setError(toErrorMessage(err)),
  });

  const backups = backupsQ.data ?? [];
  const totalSize = totalBackupBytes(backupsQ.data);
  const lastBackup = backups[0];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="// SYSTEM_MAINTENANCE"
        title="Mantenimiento"
        subtitle="Backups · Integridad · Operaciones críticas del sistema"
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      {canBackup && (
        <Panel padding="lg" className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan">
                // BACKUP_CONTROLLER
              </div>
              <h2 className="h-display text-2xl">Backups de la BD</h2>
            </div>
            <Button
              variant="primary"
              loading={createBackupMut.isPending}
              onClick={() => createBackupMut.mutate()}
            >
              {createBackupMut.isPending ? "GENERANDO..." : "▶ CREAR BACKUP"}
            </Button>
          </div>

          {backupsQ.isLoading && <Spinner label="cargando_backups" />}

          {backupsQ.isError && (
            <ErrorBanner
              tag="BACKUPS"
              error={backupsQ.error}
              onRetry={() => backupsQ.refetch()}
            />
          )}

          {backups.length > 0 && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <StatTile label="Backups" value={backups.length} />
                <StatTile
                  label="Volumen total"
                  value={formatBytes(totalSize)}
                  tone="magenta"
                />
                <StatTile
                  label="Último"
                  value={formatDate(lastBackup?.createdAtUtc)}
                  tone="green"
                  hint={formatTime(lastBackup?.createdAtUtc)}
                />
              </div>

              <Panel padding="none" className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="table-cyber">
                    <thead>
                      <tr>
                        <th>Archivo</th>
                        <th className="text-right">Tamaño</th>
                        <th>Fecha</th>
                      </tr>
                    </thead>
                    <tbody>
                      {backups.map((b) => (
                        <tr key={b.filePath}>
                          <td className="font-mono text-xs text-neon-cyan break-all">
                            {b.fileName}
                          </td>
                          <td className="text-right font-mono text-xs">
                            {formatBytes(b.sizeBytes)}
                          </td>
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
            <p className="font-mono text-xs text-fg-muted">
              [empty] No hay backups generados todavía.
            </p>
          )}

          <p className="font-mono text-[0.7rem] text-fg-muted border-t border-line pt-3">
            STORAGE :: <code className="text-neon-cyan">/var/opt/mssql/data/backups</code>{" "}
            · contenedor SQL Server
          </p>
        </Panel>
      )}

      {canIntegrity && (
        <Panel padding="lg" className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-magenta">
                // INTEGRITY_CHECK
              </div>
              <h2 className="h-display text-2xl">Integridad HMAC-SHA256</h2>
            </div>
            <Button
              variant="magenta"
              loading={checkIntegrityMut.isPending}
              onClick={() => checkIntegrityMut.mutate()}
            >
              {checkIntegrityMut.isPending ? "VERIFICANDO..." : "▶ EJECUTAR CHECK"}
            </Button>
          </div>

          {integrityReport ? (
            <>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <StatTile
                  label="Filas verificadas"
                  value={integrityReport.totalRowsChecked}
                />
                <StatTile
                  label="Discrepancias"
                  value={integrityReport.mismatches}
                  tone={integrityReport.mismatches === 0 ? "green" : "red"}
                />
                <StatTile
                  label="Calculado"
                  value={formatTime(integrityReport.computedAtUtc)}
                  tone="magenta"
                  hint={formatDate(integrityReport.computedAtUtc)}
                />
              </div>

              {integrityReport.mismatches === 0 ? (
                <div className="border border-neon-green/40 bg-neon-green/5 px-4 py-3 font-mono text-sm text-neon-green flex items-center gap-3">
                  <span className="text-lg" aria-hidden>
                    ✓
                  </span>
                  <span>SYSTEM INTEGRITY OK · Sin alteraciones detectadas.</span>
                </div>
              ) : (
                <Panel padding="md">
                  <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-red mb-2">
                    [!] HALLAZGOS DETECTADOS
                  </div>
                  <ul className="space-y-1 font-mono text-xs">
                    {integrityReport.findings.map((f, i) => (
                      <li key={`${f.table}-${f.rowId}-${i}`} className="text-neon-red">
                        <Chip tone="red" className="mr-2">
                          {f.table}
                        </Chip>
                        row #{f.rowId} — {f.reason}
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
            </>
          ) : (
            <p className="font-mono text-xs text-fg-muted">
              [idle] Ejecutá el check para verificar la firma HMAC-SHA256 de las filas
              críticas.
            </p>
          )}

          {/* Texto de main; tamano y contraste de la pasada de accesibilidad
              (0.65rem sobre fg-dim no llegaba al minimo de WCAG AA). */}
          <p className="font-mono text-[0.7rem] text-fg-muted border-t border-line pt-3">
            ALG :: <code className="text-neon-magenta">HMAC-SHA256</code> ·
            verificación de integridad de filas críticas
          </p>
        </Panel>
      )}
    </div>
  );
}
