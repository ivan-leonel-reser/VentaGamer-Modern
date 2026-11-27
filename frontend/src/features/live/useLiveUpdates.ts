import { HubConnectionBuilder, LogLevel } from "@microsoft/signalr";
import type { IRetryPolicy } from "@microsoft/signalr";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useToast } from "../../components/ui/toastContext";
import { getValidAccessToken } from "../../lib/api";
import type { AiAction } from "../ai/ai.types";
import { applyAiActionProposed } from "../ai/aiActions";
import { useChatUi } from "../ai/chatUi.store";
import { notifyProposals } from "../ai/notifyProposals";
import { useAuthStore } from "../auth/auth.store";
import { pushNotification } from "../notifications/notifications.api";
import type { AppNotification } from "../notifications/notifications.api";
import { applyOrderChanged, applyStockChanges } from "./liveCache";
import type { StockChange } from "./liveCache";

/** Reintentos sin fin con backoff hasta 30 s (el hub es opcional: la app anda sin el). */
const retryForever: IRetryPolicy = {
  nextRetryDelayInMilliseconds: ({ previousRetryCount }) =>
    Math.min(30_000, [0, 2_000, 5_000, 10_000][previousRetryCount] ?? 30_000),
};

/**
 * Conexion UNICA por pestana a `/hubs/live` (se monta una sola vez en el
 * shell). Anonima si no hay sesion; con token si la hay. Se reconstruye al
 * cambiar de usuario (login / logout / cambio de cuenta).
 *
 * - `stockChanged` [{productId, stock}] → caches de productos en el lugar.
 * - `notification` (NotificationDto) → campanita + toast (live region).
 * - `orderChanged` {orderId, status} → invalida ese pedido y los listados.
 * - `aiActionProposed` (AiActionDto) → upsert en las propuestas pendientes
 *   del asistente; si el chat GG esta cerrado, un toast que lo abre.
 */
export function useLiveUpdates(): void {
  const qc = useQueryClient();
  const toast = useToast();
  const userId = useAuthStore((s) => s.user?.id ?? null);
  // Esperamos a que termine el refresh inicial: si no, conectaria anonimo y
  // a los pocos ms se reconstruiria con el usuario.
  const ready = useAuthStore((s) => s.status === "ready");
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);

  useEffect(() => {
    if (!ready) return;
    const conn = new HubConnectionBuilder()
      .withUrl("/hubs/live", {
        // Sin sesion devuelve "" y SignalR conecta anonimo.
        accessTokenFactory: () => (useAuthStore.getState().token ? getValidAccessToken() : ""),
      })
      .withAutomaticReconnect(retryForever)
      .configureLogging(LogLevel.Warning)
      .build();
    let disposed = false;

    conn.on("stockChanged", (changes: StockChange[] | StockChange) => {
      applyStockChanges(qc, Array.isArray(changes) ? changes : [changes]);
    });

    conn.on("notification", (notification: AppNotification) => {
      pushNotification(qc, notification);
      toastRef.current.info(notification.body, { title: notification.title });
    });

    conn.on("aiActionProposed", (action: AiAction) => {
      if (!action || typeof action.id !== "string") return;
      applyAiActionProposed(qc, action);
      if (action.status === "Pending" && !useChatUi.getState().open) {
        notifyProposals(toastRef.current, { summary: action.summary });
      }
    });

    conn.on("orderChanged", (payload: { orderId: number; status?: string }) => {
      if (typeof payload?.orderId === "number") applyOrderChanged(qc, payload.orderId);
    });

    // Si la reconexion automatica se rinde (no deberia: reintenta siempre),
    // un intento mas cuando vuelve la red.
    const onOnline = () => {
      if (!disposed && conn.state === "Disconnected") conn.start().catch(() => undefined);
    };
    window.addEventListener("online", onOnline);

    conn.start().catch(() => undefined);

    return () => {
      disposed = true;
      window.removeEventListener("online", onOnline);
      conn.stop().catch(() => undefined);
    };
  }, [qc, userId, ready]);
}
