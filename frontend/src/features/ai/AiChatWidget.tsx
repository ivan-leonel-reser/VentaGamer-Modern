import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ComponentPropsWithoutRef, FormEvent } from "react";
import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import { Link } from "react-router-dom";
import remarkGfm from "remark-gfm";
import { useDialogA11y } from "../../components/ui/useDialogA11y";
import { useToast } from "../../components/ui/toastContext";
import { toErrorMessage } from "../../lib/errors";
import { queryKeys } from "../../lib/queryKeys";
import { useAuthStore } from "../auth/auth.store";
import { createConversation, getAiStatus, getMessages, listConversations } from "./ai.api";
import { AiActionCard } from "./AiActionCard";
import { useChatUi } from "./chatUi.store";
import { notifyProposals } from "./notifyProposals";
import { useAiActions } from "./useAiActions";
import type { AiMessage } from "./ai.types";
import { useAiChat } from "./useAiChat";
import type { ConnectionStatus, LocalMessage } from "./useAiChat";

const MAX_MESSAGE_LENGTH = 2000;

type DisplayMessage = {
  key: string;
  role: "user" | "assistant";
  content: string;
  local?: LocalMessage;
};

/**
 * Asistente "GG": boton flotante + dialogo con streaming via SignalR.
 *
 * a11y (B3): dialogo modal con trap de foco y devolucion al boton, historial
 * como `role="log"` (los lectores anuncian solo los mensajes completos:
 * mientras se transmite queda `aria-busy`), estado de conexion legible y
 * errores dentro del dialogo.
 */
export function AiChatWidget() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const toast = useToast();
  // `open` vive en un store: el hub y el toast de propuestas lo leen / abren.
  const open = useChatUi((s) => s.open);
  const setOpen = useChatUi((s) => s.setOpen);
  const toggleOpen = useChatUi((s) => s.toggle);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const dialogId = useId();

  const enabled = !!user && hasPermission("chat.use");

  // Repoll del estado del modelo: mas seguido mientras esta caido y el
  // panel abierto (asi el aviso "no disponible" se va solo).
  const statusQ = useQuery({
    queryKey: queryKeys.ai.status(),
    queryFn: getAiStatus,
    enabled,
    staleTime: 15_000,
    refetchInterval: (query) => (!open ? 120_000 : query.state.data?.available ? 60_000 : 10_000),
  });

  const convosQ = useQuery({
    queryKey: queryKeys.ai.conversations(),
    queryFn: listConversations,
    enabled: enabled && open,
  });

  // Conversacion activa derivada: la elegida o, si no, la mas reciente.
  const activeId = selectedId ?? convosQ.data?.[0]?.id ?? null;

  const messagesQ = useQuery({
    queryKey: queryKeys.ai.messages(activeId),
    queryFn: () => getMessages(activeId as number),
    enabled: enabled && open && activeId !== null,
  });

  const chat = useAiChat(enabled ? activeId : null);
  const proposals = useAiActions(enabled);
  const canUseCart = hasPermission("cart.use");

  // Al recargar con propuestas pendientes y el chat cerrado: UN toast que
  // lleva al chat (las que llegan en vivo las avisa el hub, useLiveUpdates).
  const recoveredNotified = useRef(false);
  const pendingCount = proposals.actions.length;
  useEffect(() => {
    if (!enabled || recoveredNotified.current || !proposals.isFetched) return;
    recoveredNotified.current = true;
    if (pendingCount > 0 && !useChatUi.getState().open) notifyProposals(toast, { count: pendingCount });
  }, [enabled, proposals.isFetched, pendingCount, toast]);

  const createMut = useMutation({
    mutationFn: createConversation,
    onSuccess: (c) => setSelectedId(c.id),
    onError: (err) => toast.error(toErrorMessage(err), { title: t("chat.errors.createFailed") }),
  });

  const close = () => setOpen(false);
  useDialogA11y(open, close, dialogRef, inputRef);

  const messages = useMemo(
    () => mergeMessages(messagesQ.data ?? [], chat.localMessages),
    [messagesQ.data, chat.localMessages]
  );

  // Auto-scroll al ultimo mensaje (callback ref: sin efecto ni setState).
  const scrollToEnd = (node: HTMLDivElement | null) => {
    if (node) node.scrollIntoView({ block: "end" });
  };

  if (!enabled) return null;

  const modelUp = statusQ.data?.available ?? false;
  const streaming = chat.stream.status === "streaming";
  const busy = streaming || createMut.isPending;
  const canWrite = modelUp && chat.connection === "connected" && !busy;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !canWrite) return;
    setDraft("");
    let target = activeId;
    if (target === null) {
      try {
        target = (await createMut.mutateAsync()).id;
      } catch {
        setDraft(text); // no perdemos lo que escribio
        return;
      }
    }
    await chat.send(target, text);
  }

  return (
    <>
      <button
        type="button"
        onClick={toggleOpen}
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-label={open ? t("chat.close") : t("chat.open")}
        className={`fixed bottom-6 right-6 z-40 group transition-transform ${open ? "scale-95" : "hover:scale-110"}`}
      >
        {!open && (
          <>
            <span aria-hidden className="absolute inset-0 -m-4 rounded-full bg-neon-cyan/40 blur-2xl animate-glow-pulse" />
            <span aria-hidden className="absolute inset-0 -m-2 rounded-full border-2 border-neon-cyan/70 animate-ping" />
          </>
        )}
        <span
          aria-hidden
          className={`relative flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 rounded-full font-display font-black text-xl tracking-widest2 border-2 ${
            open
              ? "bg-neon-magenta text-ink-900 border-neon-magenta shadow-glow-magenta"
              : "bg-neon-cyan text-ink-900 border-ink-900 shadow-glow-cyan ring-2 ring-neon-cyan/60"
          }`}
        >
          {open ? "✕" : "GG"}
        </span>
        {!open && (
          <span
            aria-hidden
            className="absolute right-full mr-3 top-1/2 -translate-y-1/2 hidden md:flex items-center gap-1.5 whitespace-nowrap font-mono text-[0.7rem] uppercase tracking-widest2 bg-ink-800 border border-neon-cyan/40 text-neon-cyan px-3 py-1.5 rounded shadow-panel pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity"
          >
            {t("chat.fabHint")}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={dialogRef}
          id={dialogId}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className="fixed z-50 inset-0 sm:inset-auto sm:bottom-24 sm:right-6 sm:w-[min(420px,calc(100vw-2rem))] sm:h-[min(620px,calc(100dvh-8rem))] sm:rounded-xl shadow-panel border border-line-glow bg-ink-800 flex flex-col overflow-hidden animate-rise"
          style={{ background: "linear-gradient(180deg, rgba(14,19,34,0.98) 0%, rgba(5,6,10,0.98) 100%)" }}
        >
          {/* Encabezado */}
          <div className="px-4 py-3 border-b border-line bg-ink-700/50 flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <h2 id={titleId} className="font-display font-bold text-neon-cyan tracking-widest2 uppercase">
                {t("chat.title")}
              </h2>
              <ConnectionBadge modelUp={modelUp} connection={chat.connection} onReconnect={() => void chat.reconnect()} />
            </div>
            <button
              type="button"
              onClick={() => {
                chat.dismissError();
                createMut.mutate();
              }}
              disabled={busy}
              className="min-h-[24px] px-2 py-1 font-mono text-[0.7rem] uppercase tracking-widest2 text-fg-muted hover:text-neon-cyan disabled:opacity-40"
            >
              + {t("chat.newConversation")}
            </button>
            <button
              type="button"
              onClick={close}
              aria-label={t("chat.close")}
              className="sm:hidden min-w-[32px] min-h-[32px] text-fg-muted hover:text-neon-cyan text-lg"
            >
              <span aria-hidden>✕</span>
            </button>
          </div>

          {/* Mensajes */}
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
            {!modelUp && statusQ.isFetched && (
              <div className="bg-ink-700/50 border border-neon-red/40 rounded-lg p-3 text-sm space-y-1">
                <p className="text-neon-red font-semibold">{t("chat.unavailableTitle")}</p>
                <p className="text-fg-muted">{t("chat.unavailableDescription")}</p>
                {hasPermission("roles.write") && (
                  <p className="text-fg-muted">
                    <Link to="/admin/ai" onClick={close} className="text-neon-cyan underline">
                      {t("chat.configureLink")}
                    </Link>
                  </p>
                )}
              </div>
            )}

            {messages.length === 0 && modelUp && !streaming && !messagesQ.isLoading && (
              <div className="text-center py-8 text-fg-muted text-sm">
                <div aria-hidden className="text-3xl mb-2">
                  ⚡
                </div>
                <p className="font-display uppercase tracking-widest2 text-fg">{t("chat.emptyTitle")}</p>
                <p className="text-xs mt-1">{t("chat.emptyHint")}</p>
              </div>
            )}

            <div
              role="log"
              aria-live="polite"
              aria-relevant="additions"
              aria-busy={streaming || messagesQ.isFetching}
              aria-label={t("chat.historyLabel")}
              className="space-y-3"
            >
              {messages.map((m) => (
                <MessageBubble
                  key={m.key}
                  message={m}
                  onRetry={m.local ? () => void chat.retry(m.local!.localId) : undefined}
                  onDiscard={m.local ? () => chat.discard(m.local!.localId) : undefined}
                />
              ))}
            </div>

            {streaming && (
              <MessageBubble
                message={{
                  key: "streaming",
                  role: "assistant",
                  content: chat.stream.status === "streaming" ? chat.stream.buffer || "▮" : "",
                }}
                streaming
              />
            )}

            {chat.stream.status === "error" && (
              <div role="alert" className="bg-neon-red/10 border border-neon-red/40 rounded-lg p-3 text-sm flex gap-3">
                <p className="flex-1 text-fg">{chat.stream.message}</p>
                <button
                  type="button"
                  onClick={chat.dismissError}
                  aria-label={t("common.dismissError")}
                  className="min-w-[24px] min-h-[24px] text-fg-muted hover:text-neon-cyan"
                >
                  <span aria-hidden>✕</span>
                </button>
              </div>
            )}
            <section aria-label={t("chat.actions.regionLabel")} className="space-y-2">
              {/* Live region SIEMPRE montada: anuncia la llegada de cada tarjeta. */}
              <div aria-live="polite" aria-relevant="additions" className="space-y-2">
                {proposals.actions.map((action) => (
                  <AiActionCard
                    key={action.id}
                    action={action}
                    onConfirm={proposals.confirm}
                    onReject={proposals.reject}
                    onDismiss={proposals.dismiss}
                    busy={proposals.busyId === action.id ? proposals.busyKind : null}
                    locked={proposals.busyId !== null && proposals.busyId !== action.id}
                    canConfirm={canUseCart}
                  />
                ))}
              </div>
              <div role={proposals.notice?.tone === "error" ? "alert" : "status"} aria-atomic="true">
                {proposals.notice && (
                  <div
                    className={`rounded-lg border p-2 text-xs flex items-start gap-2 ${
                      proposals.notice.tone === "error"
                        ? "border-neon-red/50 bg-neon-red/10 text-fg"
                        : "border-neon-green/50 bg-neon-green/10 text-fg"
                    }`}
                  >
                    {proposals.notice.tone === "error" && (
                      <span className="sr-only">{t("chat.actions.failedTitle")}: </span>
                    )}
                    <p className="flex-1">{proposals.notice.text}</p>
                    <button
                      type="button"
                      onClick={proposals.clearNotice}
                      aria-label={t("chat.actions.dismissNotice")}
                      className="min-w-[24px] min-h-[24px] text-fg-muted hover:text-neon-cyan"
                    >
                      <span aria-hidden>✕</span>
                    </button>
                  </div>
                )}
              </div>
            </section>
            <div
              ref={scrollToEnd}
              key={`${messages.length}-${streaming ? chat.stream.status : ""}-${proposals.actions.length}`}
            />
          </div>

          {/* Entrada */}
          <form onSubmit={(e) => void onSubmit(e)} className="border-t border-line p-3 flex gap-2">
            <label htmlFor={`${dialogId}-input`} className="sr-only">
              {t("chat.inputLabel")}
            </label>
            <input
              ref={inputRef}
              id={`${dialogId}-input`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={modelUp ? t("chat.placeholder") : t("chat.placeholderOffline")}
              maxLength={MAX_MESSAGE_LENGTH}
              autoComplete="off"
              aria-disabled={!canWrite || undefined}
              className="flex-1 min-w-0 bg-ink-900 border border-line rounded px-3 py-2 text-sm text-fg placeholder:text-fg-muted focus:border-neon-cyan focus:outline-none aria-disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={!canWrite || !draft.trim()}
              aria-label={t("chat.send")}
              className="min-w-[44px] bg-neon-cyan text-ink-900 px-4 py-2 rounded font-display font-bold tracking-widest2 disabled:opacity-40 hover:shadow-glow-cyan transition-all"
            >
              <span aria-hidden>▶</span>
            </button>
          </form>
        </div>
      )}
    </>
  );
}

/**
 * Historial del server + mensajes locales. Las copias locales ya confirmadas
 * se ocultan apenas el historial las trae (evita el duplicado de un render
 * entre que llega el refetch y se limpian).
 */
function mergeMessages(server: AiMessage[], local: LocalMessage[]): DisplayMessage[] {
  const visible = server.filter((m) => m.role === "user" || m.role === "assistant");
  const recent = new Set(visible.slice(-8).map((m) => `${m.role}:${m.content}`));
  return [
    ...visible.map((m) => ({ key: `s-${m.id}`, role: m.role as "user" | "assistant", content: m.content })),
    ...local
      .filter((m) => m.status !== "sent" || !recent.has(`${m.role}:${m.content}`))
      .map((m) => ({ key: m.localId, role: m.role, content: m.content, local: m })),
  ];
}

function ConnectionBadge({
  modelUp,
  connection,
  onReconnect,
}: {
  modelUp: boolean;
  connection: ConnectionStatus;
  onReconnect: () => void;
}) {
  const { t } = useTranslation();
  const ok = modelUp && connection === "connected";
  const label =
    connection === "reconnecting"
      ? t("chat.status.reconnecting")
      : connection === "connecting"
        ? t("chat.status.connecting")
        : connection === "disconnected"
          ? t("chat.status.disconnected")
          : modelUp
            ? t("chat.status.online")
            : t("chat.status.modelOffline");

  return (
    <div className="text-[0.7rem] font-mono uppercase tracking-widest2 flex items-center gap-1.5 flex-wrap">
      <span
        aria-hidden
        className={`inline-block w-1.5 h-1.5 rounded-full ${
          ok ? "bg-neon-green animate-glow-pulse" : connection === "disconnected" || !modelUp ? "bg-neon-red" : "bg-neon-yellow"
        }`}
      />
      <span role="status" className="text-fg-muted">
        {label}
      </span>
      {connection === "disconnected" && (
        <button type="button" onClick={onReconnect} className="min-h-[24px] text-neon-cyan underline normal-case tracking-normal">
          {t("chat.status.reconnect")}
        </button>
      )}
    </div>
  );
}

const markdownComponents: Components = {
  a: ({ href, children, ...rest }: ComponentPropsWithoutRef<"a">) => {
    const url = href ?? "";
    // Links internos (el bot devuelve /product/12) sin recargar la SPA.
    if (url.startsWith("/") && !url.startsWith("//"))
      return (
        <Link to={url} className="text-neon-cyan underline">
          {children}
        </Link>
      );
    return (
      <a {...rest} href={url} target="_blank" rel="noopener noreferrer" className="text-neon-cyan underline">
        {children}
      </a>
    );
  },
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table>{children}</table>
    </div>
  ),
};

function MessageBubble({
  message,
  streaming,
  onRetry,
  onDiscard,
}: {
  message: DisplayMessage;
  streaming?: boolean;
  onRetry?: () => void;
  onDiscard?: () => void;
}) {
  const { t } = useTranslation();
  const isUser = message.role === "user";
  const status = message.local?.status;
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${
          isUser
            ? `bg-neon-magenta/20 border text-fg ${status === "failed" ? "border-neon-red" : "border-neon-magenta/40"}`
            : "bg-ink-700/60 border border-line text-fg"
        }`}
        aria-hidden={streaming || undefined}
      >
        <div className={`font-mono text-[0.65rem] uppercase tracking-widest2 mb-1 ${isUser ? "text-fg-muted" : "text-neon-cyan"}`}>
          {isUser ? t("chat.you") : t("chat.assistant")}
          {streaming && ` · ${t("chat.typing")}`}
          {status === "sending" && ` · ${t("chat.sending")}`}
        </div>
        <div className="chat-md break-words">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
            {message.content}
          </ReactMarkdown>
        </div>
        {status === "failed" && (
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
            <span className="text-neon-red">{t("chat.failed")}</span>
            {onRetry && (
              <button type="button" onClick={onRetry} className="min-h-[24px] text-neon-cyan underline">
                {t("common.retry")}
              </button>
            )}
            {onDiscard && (
              <button type="button" onClick={onDiscard} className="min-h-[24px] text-fg-muted underline">
                {t("chat.discard")}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
