export type BackupFile = {
  fileName: string;
  filePath: string;
  sizeBytes: number;
  createdAtUtc: string;
};

export type IntegrityFinding = {
  table: string;
  rowId: number;
  reason: string;
};

export type IntegrityReport = {
  computedAtUtc: string;
  totalRowsChecked: number;
  mismatches: number;
  findings: IntegrityFinding[];
};
