import { api } from "../../lib/api";
import type { Paginated } from "../../lib/paginated";
import type { AuditEventStyle, AuditLog, AuditQuery } from "./audit.types";

const DEFAULT_PAGE_SIZE = 30;

/** Saca los strings vacios para no mandar `?username=` al backend. */
function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export async function searchAuditLogs(
  query: AuditQuery = {}
): Promise<Paginated<AuditLog>> {
  const { data } = await api.get<Paginated<AuditLog>>("/audit", {
    params: {
      page: query.page ?? 1,
      pageSize: query.pageSize ?? DEFAULT_PAGE_SIZE,
      username: clean(query.username),
      module: clean(query.module),
      from: clean(query.from),
      to: clean(query.to),
    },
  });
  return data;
}

/** Query keys de la feature (para invalidar desde otras pantallas). */
export const auditKeys = {
  all: ["audit"] as const,
  list: (query: AuditQuery) => ["audit", query] as const,
};

/**
 * Deriva tono + etiqueta a partir del mensaje del evento.
 * La etiqueta textual evita codificar el tipo de evento SOLO por color.
 */
export function classifyAuditEvent(message: string): AuditEventStyle {
  const upper = message.toUpperCase();
  if (upper.includes("DELETE")) return { kind: "delete", tone: "red", label: "DEL" };
  if (upper.includes("CREATE") || upper.includes("INSERT"))
    return { kind: "create", tone: "green", label: "NEW" };
  if (upper.includes("UPDATE") || upper.includes("MODIFY"))
    return { kind: "update", tone: "magenta", label: "UPD" };
  return { kind: "other", tone: "cyan", label: "LOG" };
}
