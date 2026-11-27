import { HubConnectionBuilder, HubConnectionState, LogLevel } from "@microsoft/signalr";
import type { HubConnection } from "@microsoft/signalr";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { getValidAccessToken } from "../../lib/api";
import i18n from "../../lib/i18n";
import { messageForCode } from "../../lib/errors";
import { queryKeys } from "../../lib/queryKeys";
import { useAuthStore } from "../auth/auth.store";

/**
 * Conexion al hub `/hubs/ai` y estado local del chat.
 *
 * Cambios de la etapa 13 (B3):
 * - El token sale de `accessTokenFactory` (renovandolo si esta por vencer) en
 *   vez de quedar congelado en la URL: antes, despues de 30 min el hub no
 *   reconectaba nunca.
 * - Estado de conexion visible (conectando / reconectando / desconectado).
 * - Un mensaje que no se pudo enviar queda en pantalla como "fallido" con
 *   boton de reintento: antes se perdia el texto.
 * - Todos los eventos se filtran por `conversationId`: si el usuario cambia
 *   de conversacion a mitad de un stream, los tokens no se mezclan.
 */

export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "disconnected";

export type LocalMessage = {
  localId: string;
  role: "user" | "assistant";
  content: string;
  /** `sending`: en vuelo · `sent`: confirmado · `failed`: no llego al server. */
  status: "sending" | "sent" | "failed";
  createdAtUtc: string;
};

export type StreamState =
  | { status: "idle" }
  | { status: "streaming"; messageId: string; buffer: string }
  | { status: "error"; message: string; code: string | null };

type StreamPayload = { conversationId?: number; messageId?: string };
type TokenPayload = StreamPayload & { token?: string };
type ErrorPayload = StreamPayload & { error?: string; message?: string };

type Overlay = { conversationId: number | null; items: LocalMessage[] };

let localCounter = 0;
const nextLocalId = () => `local-${Date.now()}-${++localCounter}`;

function errorText(code: string | null | undefined): string {
  return messageForCode(code) ?? i18n.t("chat.errors.generic");
}

export function useAiChat(conversationId: number | null) {
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const qc = useQueryClient();

  // Estado "con dueño": se guarda junto a la clave (usuario / conversacion)
  // y se deriva en el render. Asi un cambio de usuario o de conversacion no
  // necesita un setState dentro de un efecto para resetearlo.
  const [connectionState, setConnectionState] = useState<{ userId: number | null; status: ConnectionStatus }>({
    userId: null,
    status: "connecting",
  });
  const [streamState, setStreamState] = useState<{ conversationId: number | null; state: StreamState }>({
    conversationId: null,
    state: { status: "idle" },
  });
  const [overlay, setOverlay] = useState<Overlay>({ conversationId: null, items: [] });

  const connection: ConnectionStatus = connectionState.userId === userId ? connectionState.status : "connecting";
  const stream: StreamState =
    streamState.conversationId === conversationId ? streamState.state : { status: "idle" };

  const connectionRef = useRef<HubConnection | null>(null);
  // Espejo del buffer: el mensaje final NO puede armarse dentro del updater
  // de setStream (StrictMode invoca los updaters dos veces y se duplicaba).
  const bufferRef = useRef("");
  const conversationRef = useRef(conversationId);
  useEffect(() => {
    conversationRef.current = conversationId;
  }, [conversationId]);

  const setConnection = useCallback(
    (status: ConnectionStatus) => setConnectionState({ userId: useAuthStore.getState().user?.id ?? null, status }),
    []
  );

  /** Actualiza el stream de la conversacion activa (el de otra queda descartado). */
  const setStream = useCallback((next: StreamState | ((prev: StreamState) => StreamState)) => {
    setStreamState((prev) => {
      const current = conversationRef.current;
      const base: StreamState = prev.conversationId === current ? prev.state : { status: "idle" };
      return { conversationId: current, state: typeof next === "function" ? next(base) : next };
    });
  }, []);

  const isCurrent = (payload: StreamPayload | undefined) =>
    payload?.conversationId === undefined || payload.conversationId === conversationRef.current;

  const updateItems = useCallback((targetConversation: number, fn: (items: LocalMessage[]) => LocalMessage[]) => {
    setOverlay((prev) =>
      prev.conversationId === targetConversation
        ? { conversationId: targetConversation, items: fn(prev.items) }
        : { conversationId: targetConversation, items: fn([]) }
    );
  }, []);

  /* ----------------------------- conexion ----------------------------- */

  useEffect(() => {
    if (userId === null) return;

    const conn = new HubConnectionBuilder()
      .withUrl("/hubs/ai", { accessTokenFactory: getValidAccessToken })
      .withAutomaticReconnect([0, 2_000, 5_000, 10_000, 20_000, 30_000])
      .configureLogging(LogLevel.Warning)
      .build();
    connectionRef.current = conn;
    let disposed = false;

    conn.onreconnecting(() => !disposed && setConnection("reconnecting"));
    conn.onreconnected(() => !disposed && setConnection("connected"));
    conn.onclose(() => {
      if (disposed) return;
      setConnection("disconnected");
      // Si se corta en medio de una respuesta, no dejamos el "transmitiendo".
      setStream((s) =>
        s.status === "streaming" ? { status: "error", code: null, message: i18n.t("chat.errors.connectionLost") } : s
      );
    });

    conn.on("AiStreamStart", (payload: StreamPayload) => {
      if (!isCurrent(payload)) return;
      bufferRef.current = "";
      setStream({ status: "streaming", messageId: payload.messageId ?? "", buffer: "" });
      const target = conversationRef.current;
      if (target !== null)
        updateItems(target, (items) =>
          items.map((m) => (m.role === "user" && m.status === "sending" ? { ...m, status: "sent" } : m))
        );
    });

    conn.on("AiStreamToken", (payload: TokenPayload) => {
      if (!isCurrent(payload) || !payload.token) return;
      bufferRef.current += payload.token;
      const token = payload.token;
      setStream((s) =>
        s.status === "streaming" && (!payload.messageId || s.messageId === payload.messageId)
          ? { ...s, buffer: s.buffer + token }
          : s
      );
    });

    conn.on("AiStreamEnd", (payload: StreamPayload) => {
      if (!isCurrent(payload)) return;
      const content = bufferRef.current;
      bufferRef.current = "";
      setStream({ status: "idle" });
      const target = conversationRef.current;
      if (target === null) return;
      if (content)
        updateItems(target, (items) => [
          ...items,
          { localId: nextLocalId(), role: "assistant", content, status: "sent", createdAtUtc: new Date().toISOString() },
        ]);
      // El historial del server pasa a ser la fuente de verdad: cuando llega,
      // descartamos las copias locales ya confirmadas (los fallidos quedan).
      void qc.invalidateQueries({ queryKey: queryKeys.ai.messages(target) }).then(() =>
        updateItems(target, (items) => items.filter((m) => m.status !== "sent"))
      );
      void qc.invalidateQueries({ queryKey: queryKeys.ai.conversations() });
    });

    conn.on("AiStreamError", (payload: ErrorPayload) => {
      if (!isCurrent(payload)) return;
      bufferRef.current = "";
      const code = payload.error ?? null;
      setStream({ status: "error", code, message: errorText(code) });
      const target = conversationRef.current;
      if (target !== null)
        updateItems(target, (items) =>
          items.map((m) => (m.role === "user" && m.status === "sending" ? { ...m, status: "failed" } : m))
        );
      if (code === "ollama_offline") void qc.invalidateQueries({ queryKey: queryKeys.ai.status() });
    });

    conn
      .start()
      .then(() => !disposed && setConnection("connected"))
      .catch(() => !disposed && setConnection("disconnected"));

    return () => {
      disposed = true;
      connectionRef.current = null;
      conn.stop().catch(() => undefined);
    };
  }, [userId, qc, setConnection, setStream, updateItems]);

  /** Reintento manual cuando la reconexion automatica se rindio. */
  const reconnect = useCallback(async () => {
    const conn = connectionRef.current;
    if (!conn || conn.state !== HubConnectionState.Disconnected) return;
    setConnection("connecting");
    try {
      await conn.start();
      setConnection("connected");
    } catch {
      setConnection("disconnected");
    }
  }, [setConnection]);

  /* ------------------------------ envio ------------------------------- */

  const deliver = useCallback(
    async (targetConversation: number, localId: string, text: string) => {
      const conn = connectionRef.current;
      const markFailed = () =>
        updateItems(targetConversation, (items) =>
          items.map((m) => (m.localId === localId ? { ...m, status: "failed" } : m))
        );
      if (!conn || conn.state !== HubConnectionState.Connected) {
        markFailed();
        setStream({ status: "error", code: null, message: i18n.t("chat.errors.notConnected") });
        return;
      }
      setStream({ status: "idle" });
      try {
        await conn.invoke("SendMessage", targetConversation, text);
      } catch {
        markFailed();
        setStream({ status: "error", code: null, message: i18n.t("chat.errors.sendFailed") });
      }
    },
    [setStream, updateItems]
  );

  /** Envia un mensaje nuevo a `targetConversation` (puede ser recien creada). */
  const send = useCallback(
    async (targetConversation: number, text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const localId = nextLocalId();
      updateItems(targetConversation, (items) => [
        ...items,
        { localId, role: "user", content: trimmed, status: "sending", createdAtUtc: new Date().toISOString() },
      ]);
      await deliver(targetConversation, localId, trimmed);
    },
    [deliver, updateItems]
  );

  /** Reintenta un mensaje que quedo como fallido. */
  const retry = useCallback(
    async (localId: string) => {
      const target = conversationRef.current;
      if (target === null) return;
      const message = overlay.conversationId === target ? overlay.items.find((m) => m.localId === localId) : undefined;
      if (!message) return;
      updateItems(target, (items) => items.map((m) => (m.localId === localId ? { ...m, status: "sending" } : m)));
      await deliver(target, localId, message.content);
    },
    [deliver, overlay, updateItems]
  );

  /** Saca de pantalla un mensaje fallido que el usuario no quiere reintentar. */
  const discard = useCallback(
    (localId: string) => {
      const target = conversationRef.current;
      if (target !== null) updateItems(target, (items) => items.filter((m) => m.localId !== localId));
    },
    [updateItems]
  );

  const dismissError = useCallback(
    () => setStream((s) => (s.status === "error" ? { status: "idle" } : s)),
    [setStream]
  );

  return {
    connection,
    reconnect,
    stream,
    /** Mensajes locales de la conversacion activa (optimistas, fallidos, recien llegados). */
    localMessages: overlay.conversationId === conversationId ? overlay.items : [],
    send,
    retry,
    discard,
    dismissError,
  };
}
