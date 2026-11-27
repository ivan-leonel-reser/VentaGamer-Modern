import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useToast } from "../../components/ui/toastContext";
import { toApiError } from "../../lib/errors";
import { queryKeys } from "../../lib/queryKeys";
import { changeOrderStatus } from "../cart/cart.api";
import type { Order, OrderStatus } from "../cart/cart.types";

type Variables = { order: Order; to: OrderStatus; note?: string };

/**
 * Cambio de estado con `If-Match`. Si otro usuario lo cambio mientras tanto
 * (412 `version_desactualizada`) recargamos el pedido y avisamos: el usuario
 * ve el estado real y decide de nuevo, en vez de pisar el cambio ajeno.
 */
export function useChangeOrderStatus() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();

  const mutation = useMutation({
    mutationFn: ({ order, to, note }: Variables) => changeOrderStatus(order.id, to, order.version, note),
    onSuccess: (updated) => {
      qc.setQueryData(queryKeys.orders.detail(updated.id), updated);
      void qc.invalidateQueries({ queryKey: queryKeys.orders.mine() });
      void qc.invalidateQueries({ queryKey: queryKeys.orders.admin() });
      toast.success(t("orders.statusChanged", { id: updated.id, status: t(`orders.status.${updated.status}`) }));
    },
    onError: (err, { order }) => {
      const apiError = toApiError(err);
      // Con 412/409 lo que vemos ya no es el estado real: recargar siempre.
      void qc.invalidateQueries({ queryKey: queryKeys.orders.detail(order.id) });
      void qc.invalidateQueries({ queryKey: queryKeys.orders.mine() });
      void qc.invalidateQueries({ queryKey: queryKeys.orders.admin() });
      if (apiError.status === 412 || apiError.code === "version_desactualizada")
        toast.info(t("orders.staleVersion", { id: order.id }), { title: t("orders.staleTitle") });
      else toast.error(apiError.message, { title: t("orders.statusFailed", { id: order.id }) });
    },
  });

  return {
    change: (variables: Variables) => mutation.mutate(variables),
    changeAsync: (variables: Variables) => mutation.mutateAsync(variables),
    isPending: mutation.isPending,
    isPendingFor: (orderId: number) => mutation.isPending && mutation.variables?.order.id === orderId,
  };
}
