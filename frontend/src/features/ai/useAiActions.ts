import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { toApiError } from "../../lib/errors";
import { queryKeys } from "../../lib/queryKeys";
import { confirmAction, getPendingActions, rejectAction } from "./ai.api";
import type { AiAction } from "./ai.types";
import { isTerminalActionError, removeActionFromCache } from "./aiActions";

export type ActionNotice = { tone: "ok" | "error"; text: string };

/**
 * Propuestas pendientes del asistente + confirmar / rechazar.
 *
 * - La lista sale de `GET /api/ai/actions` (recupera al recargar) y el hub
 *   (`aiActionProposed`) le hace upsert en la misma cache.
 * - Confirmar devuelve el carrito: se escribe directo en `queryKeys.cart()`.
 * - Un 4xx (409 `accion_no_pendiente`, 404 `accion_no_encontrada`, stock...)
 *   saca la tarjeta; un 5xx / red caida la deja para reintentar.
 * - `notice` es el resultado para la live region DENTRO del chat (el dialogo
 *   es modal: los toasts de afuera no siempre se anuncian).
 */
export function useAiActions(enabled: boolean) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  const actionsQ = useQuery({
    queryKey: queryKeys.ai.actions(),
    queryFn: getPendingActions,
    enabled,
    staleTime: 30_000,
  });

  const fail = useCallback(
    (err: unknown, action: AiAction) => {
      const apiError = toApiError(err);
      if (isTerminalActionError(apiError.status)) removeActionFromCache(qc, action.id);
      setNotice({ tone: "error", text: apiError.message });
    },
    [qc]
  );

  const confirmMut = useMutation({
    mutationFn: (action: AiAction) => confirmAction(action.id),
    onSuccess: (result, action) => {
      removeActionFromCache(qc, action.id);
      if (result?.cart) qc.setQueryData(queryKeys.cart(), result.cart);
      else void qc.invalidateQueries({ queryKey: queryKeys.cart() });
      setNotice({ tone: "ok", text: t("chat.actions.confirmed", { summary: action.summary }) });
    },
    onError: (err, action) => {
      fail(err, action);
      // El carrito pudo haber cambiado igual (ej. otra pestana): lo releemos.
      void qc.invalidateQueries({ queryKey: queryKeys.cart() });
    },
  });

  const rejectMut = useMutation({
    mutationFn: (action: AiAction) => rejectAction(action.id),
    onSuccess: (_result, action) => {
      removeActionFromCache(qc, action.id);
      setNotice({ tone: "ok", text: t("chat.actions.rejected", { summary: action.summary }) });
    },
    onError: fail,
  });

  const busyId = confirmMut.isPending
    ? (confirmMut.variables?.id ?? null)
    : rejectMut.isPending
      ? (rejectMut.variables?.id ?? null)
      : null;

  return {
    actions: actionsQ.data ?? [],
    isFetched: actionsQ.isFetched,
    confirm: (action: AiAction) => {
      setNotice(null);
      confirmMut.mutate(action);
    },
    reject: (action: AiAction) => {
      setNotice(null);
      rejectMut.mutate(action);
    },
    /** Saca de la lista una propuesta ya vencida (el server la expira solo). */
    dismiss: (action: AiAction) => removeActionFromCache(qc, action.id),
    busyId,
    busyKind: confirmMut.isPending ? ("confirm" as const) : rejectMut.isPending ? ("reject" as const) : null,
    notice,
    clearNotice: () => setNotice(null),
  };
}
