export type AiConversationSummary = {
  id: number;
  title: string;
  updatedAtUtc: string;
  messageCount: number;
};

export type AiMessage = {
  id: number;
  role: "user" | "assistant" | "tool";
  content: string;
  toolName: string | null;
  createdAtUtc: string;
};

export type AiStatus = { available: boolean };

/** Estado de una propuesta del asistente (enum `AiActionStatus` del backend). */
export type AiActionStatus = "Pending" | "Confirmed" | "Rejected" | "Expired" | "Failed";

/**
 * Propuesta de ESCRITURA del asistente (human-in-the-loop): el LLM nunca
 * escribe, crea la propuesta y el usuario la confirma o rechaza. El `summary`
 * lo arma el servidor (no el modelo) y se muestra tal cual.
 */
export type AiAction = {
  /** Guid. */
  id: string;
  kind: string;
  summary: string;
  status: AiActionStatus | string;
  createdAtUtc: string;
  expiresAtUtc: string;
  productId: number | null;
  quantity: number | null;
  failureCode: string | null;
};
