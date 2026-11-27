import type { ToastApi } from "../../components/ui/toastContext";
import i18n from "../../lib/i18n";
import { useChatUi } from "./chatUi.store";

/**
 * Toast "el asistente propone algo" para cuando el chat esta CERRADO, con un
 * boton que lo abre (la tarjeta con Confirmar/Rechazar vive en el chat).
 * Con `summary` muestra esa propuesta; si no, cuantas hay pendientes.
 */
export function notifyProposals(toast: ToastApi, input: { summary?: string; count?: number }): number {
  const t = i18n.t.bind(i18n);
  let id = -1;
  const text = input.summary ?? t("chat.actions.toastPending", { count: input.count ?? 1 });
  const body = (
    <span className="block">
      <span className="block">{text}</span>
      <button
        type="button"
        onClick={() => {
          useChatUi.getState().setOpen(true);
          toast.dismiss(id);
        }}
        className="mt-2 min-h-[24px] font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-cyan underline"
      >
        {t("chat.actions.openChat")}
      </button>
    </span>
  );
  id = toast.info(body, { title: t("chat.actions.toastTitle"), duration: 12_000 });
  return id;
}
