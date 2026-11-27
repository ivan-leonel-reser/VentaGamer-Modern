import type { QueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { queryKeys } from "../../lib/queryKeys";

export type AppNotification = {
  id: number;
  kind: string;
  title: string;
  body: string;
  /** Ruta interna a la que lleva el aviso (`/orders/12`), si tiene. */
  link: string | null;
  createdAtUtc: string;
  read: boolean;
};

export type NotificationInbox = {
  items: AppNotification[];
  unreadCount: number;
  totalItems: number;
  page: number;
  pageSize: number;
};

export async function getInbox(params: { unreadOnly?: boolean; page?: number; pageSize?: number } = {}) {
  const { data } = await api.get<NotificationInbox>("/notifications", {
    params: { unreadOnly: params.unreadOnly || undefined, page: params.page ?? 1, pageSize: params.pageSize ?? 20 },
  });
  return data;
}

export async function markRead(id: number): Promise<void> {
  await api.post(`/notifications/${id}/read`);
}

export async function markAllRead(): Promise<{ updated: number }> {
  const { data } = await api.post<{ updated: number }>("/notifications/read-all");
  return data;
}

/* ------------------------- helpers de cache ------------------------- */

function patchInboxes(qc: QueryClient, fn: (inbox: NotificationInbox) => NotificationInbox) {
  qc.setQueriesData<NotificationInbox>({ queryKey: queryKeys.notifications.all() }, (inbox) =>
    inbox ? fn(inbox) : inbox
  );
}

/** Aviso nuevo por tiempo real: arriba de la lista y +1 sin leer (sin refetch). */
export function pushNotification(qc: QueryClient, notification: AppNotification) {
  patchInboxes(qc, (inbox) => {
    if (inbox.items.some((n) => n.id === notification.id)) return inbox;
    return {
      ...inbox,
      items: [notification, ...inbox.items].slice(0, inbox.pageSize),
      totalItems: inbox.totalItems + 1,
      unreadCount: inbox.unreadCount + (notification.read ? 0 : 1),
    };
  });
}

/** Marca leido de forma optimista (y devuelve el snapshot para deshacer). */
export function markReadInCache(qc: QueryClient, id: number | "all") {
  const snapshot = qc.getQueriesData<NotificationInbox>({ queryKey: queryKeys.notifications.all() });
  patchInboxes(qc, (inbox) => {
    let changed = 0;
    const items = inbox.items.map((n) => {
      if (n.read || (id !== "all" && n.id !== id)) return n;
      changed++;
      return { ...n, read: true };
    });
    const unreadCount = id === "all" ? 0 : Math.max(0, inbox.unreadCount - changed);
    return { ...inbox, items, unreadCount };
  });
  return () => snapshot.forEach(([key, data]) => qc.setQueryData(key, data));
}
