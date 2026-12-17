import type { QueryClient } from "@tanstack/react-query";
import { apiDateToMs } from "../../lib/format";
import { queryKeys } from "../../lib/queryKeys";
import type { AiAction } from "./ai.types";

/**
 * Logica pura de las propuestas del asistente (human-in-the-loop).
 *
 * La cache `queryKeys.ai.actions()` guarda SOLO las pendientes: el evento
 * `aiActionProposed` del hub hace upsert, y confirmar/rechazar las saca.
 */

export function isPending(action: AiAction): boolean {
  return action.status === "Pending";
}

function createdMs(action: AiAction): number {
  return apiDateToMs(action.createdAtUtc) ?? 0;
}

/**
 * Inserta o reemplaza por `id`. Si la version nueva ya no esta pendiente
 * (otra pestana la confirmo), se saca. Orden: la mas vieja primero (como
 * las devuelve `GET /api/ai/actions`).
 */
export function upsertAction(list: readonly AiAction[] | undefined, action: AiAction): AiAction[] {
  const rest = (list ?? []).filter((a) => a.id !== action.id);
  if (!isPending(action)) return rest;
  return [...rest, action].sort((a, b) => createdMs(a) - createdMs(b));
}

export function removeAction(list: readonly AiAction[] | undefined, id: string): AiAction[] {
  return (list ?? []).filter((a) => a.id !== id);
}

/** Evento del hub: upsert en la cache de pendientes (cero requests). */
export function applyAiActionProposed(qc: QueryClient, action: AiAction): void {
  if (!action || typeof action.id !== "string") return;
  qc.setQueryData<AiAction[]>(queryKeys.ai.actions(), (prev) => upsertAction(prev, action));
}

export function removeActionFromCache(qc: QueryClient, id: string): void {
  qc.setQueryData<AiAction[]>(queryKeys.ai.actions(), (prev) => removeAction(prev, id));
}

/** Segundos enteros que faltan hasta `expiresAtUtc` (nunca negativo). */
export function secondsLeft(expiresAtUtc: string, nowMs: number): number {
  const expires = apiDateToMs(expiresAtUtc);
  if (expires === null) return 0;
  return Math.max(0, Math.ceil((expires - nowMs) / 1000));
}

/** `272` ⇒ `"4:32"`; `3725` ⇒ `"1:02:05"`. */
export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const ss = String(seconds).padStart(2, "0");
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, "0")}:${ss}`;
  return `${minutes}:${ss}`;
}

/**
 * Un error al confirmar/rechazar ¿deja la propuesta muerta? Todo 4xx si:
 * 409 `accion_no_pendiente`, 404 `accion_no_encontrada` y los del carrito
 * (`stock_insuficiente`), que el servidor marca como `Failed`. Un 5xx o la
 * red caida no: la tarjeta queda para reintentar.
 */
export function isTerminalActionError(status: number): boolean {
  return status >= 400 && status < 500 && status !== 401 && status !== 429;
}
