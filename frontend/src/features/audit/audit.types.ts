export type AuditLog = {
  id: number;
  eventUtc: string;
  module: string;
  message: string;
  userId: number | null;
  username: string | null;
};

/** Filtros que expone `GET /api/audit` (username, module, from, to). */
export type AuditFilters = {
  username?: string;
  module?: string;
  /** `YYYY-MM-DD` o ISO completo. */
  from?: string;
  /** `YYYY-MM-DD` o ISO completo. */
  to?: string;
};

export type AuditQuery = AuditFilters & {
  page?: number;
  pageSize?: number;
};

export const EMPTY_AUDIT_FILTERS: Required<AuditFilters> = {
  username: "",
  module: "",
  from: "",
  to: "",
};

export type AuditEventKind = "create" | "update" | "delete" | "other";

/** Tono + etiqueta textual del evento (el color solo no alcanza — a11y 3.5). */
export type AuditEventStyle = {
  kind: AuditEventKind;
  tone: "cyan" | "magenta" | "green" | "red";
  label: string;
};
