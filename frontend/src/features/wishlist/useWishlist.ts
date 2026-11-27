import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { useToast } from "../../components/ui/toastContext";
import { toErrorMessage } from "../../lib/errors";
import { queryKeys } from "../../lib/queryKeys";
import { useAuthStore } from "../auth/auth.store";
import { deleteWishlistItem, getWishlist, putWishlistItem } from "./wishlist.api";
import type { WishlistItem, WishlistWatch } from "./wishlist.api";

/** `true` si el usuario logueado puede usar la lista de deseos. */
export function useCanUseWishlist(): boolean {
  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  return !!user && hasPermission("wishlist.use");
}

/** La lista completa (una sola query compartida por el corazón de todas las tarjetas). */
export function useWishlistQuery() {
  const enabled = useCanUseWishlist();
  return useQuery({
    queryKey: queryKeys.wishlist.all(),
    queryFn: getWishlist,
    enabled,
    staleTime: 30_000,
  });
}

/** Set de ids en la lista, para pintar el corazón sin una request por producto. */
export function useWishlistIds(): Set<number> {
  const { data } = useWishlistQuery();
  return useMemo(() => new Set((data ?? []).map((item) => item.productId)), [data]);
}

type ToggleInput = { productId: number; title: string; inList: boolean };

/**
 * Lista optimista: la baja saca el item; el alta agrega un placeholder (sin
 * precio real) que el refetch de `onSettled` reemplaza por el del servidor.
 */
export function toggledList(list: WishlistItem[], productId: number, title: string, inList: boolean): WishlistItem[] {
  if (inList) return list.filter((item) => item.productId !== productId);
  if (list.some((item) => item.productId === productId)) return list;
  return [
    ...list,
    {
      productId,
      title,
      category: "",
      imageUrl: null,
      price: 0,
      stock: 0,
      isActive: true,
      notifyPriceDrop: true,
      notifyBackInStock: true,
      targetPrice: null,
      addedAtUtc: new Date().toISOString(),
    },
  ];
}

/**
 * Alta / baja con actualización optimista: el corazón cambia al instante y,
 * si el servidor falla, vuelve atrás con un toast que dice qué pasó.
 */
export function useToggleWishlist() {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const key = queryKeys.wishlist.all();

  const mutation = useMutation({
    mutationFn: async ({ productId, inList }: ToggleInput) => {
      if (inList) await deleteWishlistItem(productId);
      else await putWishlistItem(productId, { notifyPriceDrop: true, notifyBackInStock: true });
    },
    onMutate: async ({ productId, title, inList }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<WishlistItem[]>(key);
      queryClient.setQueryData<WishlistItem[]>(key, toggledList(previous ?? [], productId, title, inList));
      return { previous };
    },
    onError: (err, input, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
      toast.error(toErrorMessage(err), { title: t("wishlist.toast.failed", { title: input.title }) });
    },
    onSuccess: (_data, input) => {
      toast.success(
        input.inList ? t("wishlist.toast.removed", { title: input.title }) : t("wishlist.toast.added", { title: input.title }),
        { title: t("wishlist.toast.title") }
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  const toggle = useCallback(
    (input: ToggleInput) => {
      if (!user) {
        navigate(`/login?return=${encodeURIComponent(`${location.pathname}${location.search}`)}`);
        return;
      }
      mutation.mutate(input);
    },
    [user, navigate, location.pathname, location.search, mutation]
  );

  return {
    toggle,
    pendingProductId: mutation.isPending ? (mutation.variables?.productId ?? null) : null,
  };
}

/** Editar qué vigila el agente para un producto que ya está en la lista. */
export function useUpdateWatch() {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ productId, watch }: { productId: number; title: string; watch: WishlistWatch }) =>
      putWishlistItem(productId, watch),
    onSuccess: (_data, { title }) => {
      toast.success(t("wishlist.toast.saved", { title }), { title: t("wishlist.toast.title") });
      void queryClient.invalidateQueries({ queryKey: queryKeys.wishlist.all() });
    },
  });
}
