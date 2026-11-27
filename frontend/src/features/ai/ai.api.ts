import { api } from "../../lib/api";
import type { Cart } from "../cart/cart.types";
import type { AiAction, AiConversationSummary, AiMessage, AiStatus } from "./ai.types";

export const getAiStatus = async (): Promise<AiStatus> =>
  (await api.get<AiStatus>("/ai/status")).data;

export const listConversations = async (): Promise<AiConversationSummary[]> =>
  (await api.get<AiConversationSummary[]>("/ai/conversations")).data;

export const createConversation = async (): Promise<{ id: number }> =>
  (await api.post<{ id: number }>("/ai/conversations")).data;

export const getMessages = async (id: number): Promise<AiMessage[]> =>
  (await api.get<AiMessage[]>(`/ai/conversations/${id}/messages`)).data;

export const deleteConversation = async (id: number): Promise<void> => {
  await api.delete(`/ai/conversations/${id}`);
};

export type ConfirmActionResult = { action: AiAction; cart: Cart | null };

/** Propuestas PENDIENTES del usuario (para recuperarlas al recargar). */
export const getPendingActions = async (): Promise<AiAction[]> =>
  (await api.get<AiAction[]>("/ai/actions")).data ?? [];

/**
 * Ejecuta la propuesta (requiere `cart.use`). Errores: 409 `accion_no_pendiente`
 * (ya se resolvio o vencio), 404 `accion_no_encontrada`, y los del carrito
 * (`stock_insuficiente`...), que dejan la propuesta en `Failed`.
 */
export const confirmAction = async (id: string): Promise<ConfirmActionResult> =>
  (await api.post<ConfirmActionResult>(`/ai/actions/${encodeURIComponent(id)}/confirm`)).data;

export const rejectAction = async (id: string): Promise<AiAction> =>
  (await api.post<AiAction>(`/ai/actions/${encodeURIComponent(id)}/reject`)).data;
