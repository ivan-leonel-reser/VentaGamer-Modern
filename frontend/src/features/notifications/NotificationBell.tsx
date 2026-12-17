import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useToast } from "../../components/ui/toastContext";
import { toErrorMessage } from "../../lib/errors";
import { formatDateTime } from "../../lib/format";
import { queryKeys } from "../../lib/queryKeys";
import { useAuthStore } from "../auth/auth.store";
import { getInbox, markAllRead, markRead, markReadInCache } from "./notifications.api";
import type { AppNotification } from "./notifications.api";

/**
 * Campanita de avisos (U6). Panel desplegable NO modal: Esc o click afuera
 * lo cierran y el foco vuelve al boton. Los avisos nuevos llegan por el hub
 * `/hubs/live` (useLiveUpdates) y se suman a la cache sin refetch.
 */
export function NotificationBell() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const inboxQ = useQuery({
    queryKey: queryKeys.notifications.inbox(),
    queryFn: () => getInbox({ page: 1, pageSize: 20 }),
    enabled: !!user,
    staleTime: 60_000,
  });

  const readMut = useMutation({
    mutationFn: (id: number) => markRead(id),
    onMutate: (id) => markReadInCache(qc, id),
    onError: (err, _id, undo) => {
      undo?.();
      toast.error(toErrorMessage(err), { title: t("notifications.markFailed") });
    },
  });

  const readAllMut = useMutation({
    mutationFn: markAllRead,
    onMutate: () => markReadInCache(qc, "all"),
    onError: (err, _v, undo) => {
      undo?.();
      toast.error(toErrorMessage(err), { title: t("notifications.markFailed") });
    },
  });

  // Esc y click afuera (solo mientras esta abierto). Suscripcion a eventos
  // del documento: es sincronizacion con un sistema externo, no estado.
  useEffect(() => {
    if (!open) return;
    const close = (returnFocus: boolean) => {
      setOpen(false);
      if (returnFocus) buttonRef.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(true);
    };
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  if (!user) return null;

  const inbox = inboxQ.data;
  const unread = inbox?.unreadCount ?? 0;

  function openNotification(n: AppNotification) {
    if (!n.read) readMut.mutate(n.id);
    if (n.link && n.link.startsWith("/") && !n.link.startsWith("//")) {
      setOpen(false);
      navigate(n.link);
    }
  }

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={unread > 0 ? t("notifications.buttonUnread", { count: unread }) : t("notifications.button")}
        className="relative min-w-[40px] min-h-[40px] flex items-center justify-center border border-line hover:border-neon-cyan text-fg hover:text-neon-cyan transition-colors"
      >
        <svg aria-hidden viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" />
          <path d="M10 20a2 2 0 0 0 4 0" />
        </svg>
        {unread > 0 && (
          <span
            aria-hidden
            className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-neon-magenta text-ink-900 text-[0.65rem] font-bold flex items-center justify-center"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="region"
          aria-label={t("notifications.title")}
          className="absolute right-0 mt-2 z-50 w-[min(360px,calc(100vw-2rem))] max-h-[min(480px,70dvh)] overflow-y-auto panel bg-none bg-ink-800 shadow-panel"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-line">
            <h2 className="font-display font-bold uppercase tracking-widest2 text-sm">{t("notifications.title")}</h2>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => readAllMut.mutate()}
                disabled={readAllMut.isPending}
                className="min-h-[24px] text-xs text-neon-cyan underline disabled:opacity-50"
              >
                {t("notifications.markAll")}
              </button>
            )}
          </div>

          {inboxQ.isLoading ? (
            <p role="status" className="px-4 py-6 text-sm text-fg-muted">
              {t("common.loading")}
            </p>
          ) : inboxQ.isError ? (
            <p className="px-4 py-6 text-sm text-neon-red">
              {t("notifications.loadError")}{" "}
              <button type="button" onClick={() => void inboxQ.refetch()} className="underline text-neon-cyan">
                {t("common.retry")}
              </button>
            </p>
          ) : !inbox || inbox.items.length === 0 ? (
            <p className="px-4 py-6 text-sm text-fg-muted">{t("notifications.empty")}</p>
          ) : (
            <ul className="divide-y divide-line">
              {inbox.items.map((n) => (
                <li key={n.id} className={`px-4 py-3 ${n.read ? "" : "bg-neon-cyan/5"}`}>
                  <div className="flex items-start gap-2">
                    {!n.read && <span aria-hidden className="mt-1.5 w-2 h-2 rounded-full bg-neon-cyan shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-sm text-fg">
                        {!n.read && <span className="sr-only">{t("notifications.unread")}: </span>}
                        {n.title}
                      </p>
                      <p className="text-sm text-fg-muted">{n.body}</p>
                      <time dateTime={n.createdAtUtc} className="block font-mono text-xs text-fg-muted mt-1">
                        {formatDateTime(n.createdAtUtc)}
                      </time>
                      <div className="mt-1 flex flex-wrap gap-3 text-xs">
                        {n.link && (
                          <button type="button" onClick={() => openNotification(n)} className="min-h-[24px] text-neon-cyan underline">
                            {t("notifications.open")}
                          </button>
                        )}
                        {!n.read && (
                          <button
                            type="button"
                            onClick={() => readMut.mutate(n.id)}
                            className="min-h-[24px] text-fg-muted underline"
                            aria-label={t("notifications.markReadAria", { title: n.title })}
                          >
                            {t("notifications.markRead")}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
