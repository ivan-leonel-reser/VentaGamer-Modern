import { api } from "../../lib/api";
import type { BackupFile, IntegrityReport } from "./maintenance.types";

/** `GET /api/maintenance/backups` — policy `backup.manage`. */
export async function listBackups(): Promise<BackupFile[]> {
  const { data } = await api.get<BackupFile[]>("/maintenance/backups");
  return data;
}

/** `POST /api/maintenance/backup` — policy `backup.manage`. */
export async function createBackup(): Promise<BackupFile> {
  const { data } = await api.post<BackupFile>("/maintenance/backup");
  return data;
}

/** `GET /api/maintenance/integrity` — policy `integrity.check`. */
export async function checkIntegrity(): Promise<IntegrityReport> {
  const { data } = await api.get<IntegrityReport>("/maintenance/integrity");
  return data;
}

export const maintenanceKeys = {
  backups: ["backups"] as const,
  integrity: ["integrity"] as const,
};

/** Suma de tamanos de una lista de backups (bytes). */
export function totalBackupBytes(backups: BackupFile[] | undefined): number {
  return backups?.reduce((sum, backup) => sum + backup.sizeBytes, 0) ?? 0;
}
