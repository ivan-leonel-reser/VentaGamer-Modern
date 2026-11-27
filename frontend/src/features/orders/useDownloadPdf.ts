import { useMutation } from "@tanstack/react-query";
import { useToast } from "../../components/ui/toastContext";
import { toErrorMessage } from "../../lib/errors";
import { downloadOrderPdf } from "../cart/cart.api";

/**
 * Descarga el comprobante PDF de una orden (bug M7 / mejora 1.6).
 *
 * Antes esto estaba duplicado en `OrderDetailPage` y `AdminOrdersPage` como un
 * `async function` sin try/catch: si el token vencía, el 401 quedaba como
 * unhandled rejection y el botón "no hacía nada". Ahora hay estado de carga y
 * toast de error.
 *
 * ```tsx
 * const pdf = useDownloadPdf();
 * <Button loading={pdf.isPendingFor(order.id)} onClick={() => pdf.download(order.id)}>
 * ```
 */
export function useDownloadPdf() {
  const toast = useToast();

  const mutation = useMutation({
    mutationFn: async (orderId: number) => {
      const blob = await downloadOrderPdf(orderId);
      const url = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `VentaGamer-${orderId}.pdf`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        // Safari necesita el tick: revocar en el mismo frame aborta la descarga.
        window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      }
      return orderId;
    },
    onError: (err) =>
      toast.error(toErrorMessage(err), { title: "No se pudo bajar el PDF" }),
  });

  return {
    download: (orderId: number) => mutation.mutate(orderId),
    isPending: mutation.isPending,
    /** `true` solo para la orden que se está descargando (tablas con N botones). */
    isPendingFor: (orderId: number) =>
      mutation.isPending && mutation.variables === orderId,
  };
}
