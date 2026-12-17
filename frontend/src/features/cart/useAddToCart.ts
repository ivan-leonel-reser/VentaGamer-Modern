import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { useToast } from "../../components/ui/toastContext";
import { toErrorMessage } from "../../lib/errors";
import { queryKeys } from "../../lib/queryKeys";
import { useAuthStore } from "../auth/auth.store";
import { addItem } from "./cart.api";
import type { Cart } from "./cart.types";

export type AddToCartInput = {
  productId: number;
  /** Nombre del producto, para el toast y los mensajes de error. */
  title: string;
  quantity?: number;
};

type Options = {
  /** No mostrar el toast de exito (el llamador muestra su propio feedback). */
  silent?: boolean;
  onAdded?: (cart: Cart, input: AddToCartInput) => void;
};

/**
 * Guard comun antes de tocar el carrito: sin sesion manda a /login (y vuelve
 * a la pantalla actual), sin `cart.use` avisa.
 */
function useCartGuard() {
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  return useCallback((): boolean => {
    if (!user) {
      const back = `${location.pathname}${location.search}`;
      navigate(`/login?return=${encodeURIComponent(back)}`);
      return false;
    }
    if (!hasPermission("cart.use")) {
      toast.error(t("cart.toast.noPermission"), { title: t("cart.toast.title") });
      return false;
    }
    return true;
  }, [user, hasPermission, location.pathname, location.search, navigate, toast, t]);
}

/**
 * Agregar UN producto al carrito, con el mismo comportamiento en todas las
 * pantallas (catalogo, detalle, armador, panel de compatibilidad).
 *
 * `pendingProductId` permite poner el spinner SOLO en el boton tocado.
 */
export function useAddToCart(options: Options = {}) {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const guard = useCartGuard();
  const { silent, onAdded } = options;

  const mutation = useMutation({
    mutationFn: ({ productId, quantity = 1 }: AddToCartInput) => addItem(productId, quantity),
    onSuccess: (cart, input) => {
      queryClient.setQueryData(queryKeys.cart(), cart);
      if (!silent) {
        toast.success(
          t("cart.toast.added", { count: input.quantity ?? 1, title: input.title }),
          { title: t("cart.toast.title") }
        );
      }
      onAdded?.(cart, input);
    },
    onError: (err, input) =>
      toast.error(toErrorMessage(err), {
        title: t("cart.toast.addFailed", { title: input.title }),
      }),
  });

  const add = useCallback(
    (input: AddToCartInput) => {
      if (!guard()) return;
      mutation.mutate(input);
    },
    [guard, mutation]
  );

  return {
    add,
    isPending: mutation.isPending,
    pendingProductId: mutation.isPending ? mutation.variables?.productId ?? null : null,
  };
}

export type AddManyResult = {
  added: AddToCartInput[];
  failed: { input: AddToCartInput; message: string }[];
};

/**
 * Agregar VARIOS productos ("agregar todo" del armador, "volver a comprar").
 *
 * El backend no tiene un endpoint en lote, asi que se agregan de a uno y el
 * resultado puede ser PARCIAL: antes, si el tercero fallaba, el usuario veia
 * un error generico y no sabia que los dos primeros SI estaban en el carrito.
 * Ahora se informa cuantos entraron y cuales fallaron, y el carrito en cache
 * queda con lo ultimo que confirmo el servidor.
 */
export function useAddManyToCart() {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const guard = useCartGuard();
  const [pending, setPending] = useState(false);
  const running = useRef(false);

  const addMany = useCallback(
    async (inputs: AddToCartInput[]): Promise<AddManyResult | null> => {
      if (running.current || inputs.length === 0 || !guard()) return null;
      running.current = true;
      setPending(true);
      const result: AddManyResult = { added: [], failed: [] };
      let lastCart: Cart | null = null;
      try {
        for (const input of inputs) {
          try {
            lastCart = await addItem(input.productId, input.quantity ?? 1);
            result.added.push(input);
          } catch (err) {
            result.failed.push({ input, message: toErrorMessage(err) });
          }
        }
      } finally {
        running.current = false;
        setPending(false);
        if (lastCart) queryClient.setQueryData(queryKeys.cart(), lastCart);
        else void queryClient.invalidateQueries({ queryKey: queryKeys.cart() });
      }

      const title = t("cart.toast.title");
      if (result.failed.length === 0) {
        toast.success(t("cart.toast.addedMany", { count: result.added.length }), { title });
      } else if (result.added.length === 0) {
        toast.error(
          `${t("cart.toast.addedNone", {
            products: result.failed.map((f) => f.input.title).join(", "),
          })} ${result.failed[0].message}`,
          { title }
        );
      } else {
        // Parcial: queda en pantalla hasta que lo cierren (hay que leer que falto).
        toast.info(
          `${t("cart.toast.addedPartial", {
            added: result.added.length,
            total: inputs.length,
            products: result.failed.map((f) => f.input.title).join(", "),
          })} ${result.failed[0].message}`,
          { title, duration: 0 }
        );
      }
      return result;
    },
    [guard, queryClient, t, toast]
  );

  return { addMany, isPending: pending };
}
