import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { checkout, getCart, removeItem, toCheckoutError, updateItem } from "../features/cart/cart.api";
import type { CheckoutError } from "../features/cart/cart.api";
import type { Cart, CartItem } from "../features/cart/cart.types";
import {
  clearCheckoutAttempt,
  idempotencyKeyFor,
  isRetryableCheckoutError,
} from "../features/cart/checkoutAttempt";
import { CartBuildPanel } from "../features/compatibility/CartBuildPanel";
import { useAuthStore } from "../features/auth/auth.store";
import { toErrorMessage } from "../lib/errors";
import { formatPrice } from "../lib/format";
import { queryKeys } from "../lib/queryKeys";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { ProductImage } from "../components/ui/ProductImage";
import { Spinner } from "../components/ui/Spinner";
import { useToast } from "../components/ui/toastContext";

const CART_KEY = queryKeys.cart();

/** Recalcula el carrito con una cantidad nueva (para el update optimista). */
function withQuantity(cart: Cart, cartItemId: number, quantity: number): Cart {
  const items = cart.items.map((item) =>
    item.cartItemId === cartItemId ? { ...item, quantity, lineTotal: item.unitPrice * quantity } : item
  );
  return { ...cart, items, total: items.reduce((sum, i) => sum + i.lineTotal, 0) };
}

export function CartPage() {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [checkoutError, setCheckoutError] = useState<CheckoutError | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const cartQ = useQuery({
    queryKey: CART_KEY,
    queryFn: getCart,
    enabled: !!user,
  });

  /**
   * Bug M10: `+`/`−` calculaban la cantidad desde el snapshot del render, asi
   * que dos clicks rapidos mandaban dos PUT con el MISMO valor (1→2, 1→2).
   * Con el update optimista la cache ya refleja 2 cuando llega el segundo
   * click, que entonces manda 3. El contador de vuelo evita, ademas, que una
   * respuesta vieja pise a una nueva si vuelven desordenadas.
   */
  const inFlight = useRef(0);

  const updateMut = useMutation({
    mutationFn: ({ id, qty }: { id: number; qty: number; title: string }) => updateItem(id, qty),
    onMutate: async ({ id, qty }) => {
      inFlight.current += 1;
      await queryClient.cancelQueries({ queryKey: CART_KEY });
      const previous = queryClient.getQueryData<Cart>(CART_KEY);
      if (previous) queryClient.setQueryData(CART_KEY, withQuantity(previous, id, qty));
      return { previous };
    },
    onError: (err, vars, context) => {
      if (context?.previous) queryClient.setQueryData(CART_KEY, context.previous);
      toast.error(toErrorMessage(err), { title: t("cart.toast.updateFailed", { title: vars.title }) });
    },
    onSettled: (data) => {
      inFlight.current = Math.max(0, inFlight.current - 1);
      if (inFlight.current > 0) return; // todavia hay PUTs en vuelo: no pisamos
      if (data) queryClient.setQueryData(CART_KEY, data);
      else void queryClient.invalidateQueries({ queryKey: CART_KEY });
    },
  });

  // Bug M7: sin `onError` el DELETE fallido no decia nada y el item "no se borraba".
  const removeMut = useMutation({
    mutationFn: ({ id }: { id: number; title: string }) => removeItem(id),
    onSuccess: (data, vars) => {
      queryClient.setQueryData(CART_KEY, data);
      toast.success(t("cart.toast.removed", { title: vars.title }));
    },
    onError: (err, vars) =>
      toast.error(toErrorMessage(err), { title: t("cart.toast.removeFailed", { title: vars.title }) }),
  });

  /**
   * B6: candado SINCRONICO del checkout. `isPending` recien cambia en el
   * proximo render, asi que un doble click (o Enter + click) en el mismo tick
   * pasaba el chequeo dos veces. El ref se marca antes de llamar a `mutate`.
   */
  const submitting = useRef(false);

  const checkoutMut = useMutation({
    mutationFn: (idempotencyKey: string) => checkout(idempotencyKey),
    onSuccess: ({ order, replayed }) => {
      clearCheckoutAttempt();
      setConfirmOpen(false);
      setCheckoutError(null);
      void queryClient.invalidateQueries({ queryKey: CART_KEY });
      void queryClient.invalidateQueries({ queryKey: queryKeys.products.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.compatibility.all() });
      toast.success(
        replayed
          ? t("cart.toast.checkoutReplayed", { number: order.orderNumber })
          : t("cart.toast.checkoutOk", { number: order.orderNumber }),
        { title: t("cart.toast.checkoutTitle") }
      );
      // Mejora 1.3: el hero de celebracion solo se muestra recien comprado.
      navigate(`/orders/${order.id}`, { state: { justPurchased: true } });
    },
    onError: (err) => {
      const error = toCheckoutError(err);
      // Error de red / 5xx / compra en curso: el reintento del MISMO carrito
      // reusa la key. Rechazo definitivo (stock, baja): la proxima es nueva.
      if (!isRetryableCheckoutError(error.status, error.code)) clearCheckoutAttempt();
      // El error se muestra DENTRO del modal (B2); al cerrarlo queda en la pagina.
      setCheckoutError(error);
      if (error.code === "carrito_vacio" || error.products.length > 0) {
        void queryClient.invalidateQueries({ queryKey: CART_KEY });
      }
    },
    onSettled: () => {
      submitting.current = false;
    },
  });

  if (cartQ.isPending && !!user) {
    return (
      <div className="py-16 flex justify-center">
        <Spinner label={t("cart.loading")} />
      </div>
    );
  }
  if (!cartQ.data) {
    return (
      <EmptyState
        icon="⚠"
        headingLevel={1}
        title={t("cart.loadErrorTitle")}
        description={t("cart.loadErrorDescription")}
        action={
          <Button variant="primary" onClick={() => void cartQ.refetch()}>
            <span aria-hidden>↻</span> {t("common.retry")}
          </Button>
        }
      />
    );
  }

  const cart = cartQ.data;
  const totalItems = cart.items.reduce((s, i) => s + i.quantity, 0);
  // Contrato M1: un item con isAvailable=false hace fallar el checkout entero
  // con 409, asi que lo bloqueamos aca con un mensaje entendible.
  const unavailable = cart.items.filter((i) => !i.isAvailable);
  const blocked = unavailable.length > 0;
  const checkoutBusy = checkoutMut.isPending;

  function startCheckout() {
    if (submitting.current || checkoutBusy || blocked) return;
    setCheckoutError(null);
    setConfirmOpen(true);
  }

  function confirmCheckout() {
    if (submitting.current || !user) return;
    submitting.current = true;
    setCheckoutError(null);
    checkoutMut.mutate(idempotencyKeyFor(user.id, cart));
  }

  const isItemBusy = (item: CartItem) =>
    removeMut.isPending && removeMut.variables?.id === item.cartItemId;

  const errorContent = checkoutError && (
    <>
      {checkoutError.message}
      {checkoutError.products.length > 0 && (
        <ul className="mt-1 space-y-0.5">
          {checkoutError.products.map((p) => (
            <li key={p}>· {p}</li>
          ))}
        </ul>
      )}
    </>
  );

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={t("cart.eyebrow")}
        title={t("cart.title")}
        subtitle={
          cart.items.length > 0 ? t("cart.subtitle", { count: totalItems }) : t("cart.subtitleEmpty")
        }
      />

      {checkoutError && !confirmOpen && (
        <ErrorBanner tag={t("cart.errorTag")} message={errorContent} onDismiss={() => setCheckoutError(null)} />
      )}

      {blocked && (
        <ErrorBanner
          tag={t("cart.blockedTag")}
          message={t("cart.unavailable", {
            count: unavailable.length,
            products: unavailable.map((i) => i.productTitle).join(" · "),
          })}
        />
      )}

      {cart.items.length === 0 ? (
        <EmptyState
          icon="∅"
          headingLevel={2}
          title={t("cart.emptyTitle")}
          description={t("cart.emptyDescription")}
          action={
            <Button variant="primary" onClick={() => navigate("/")}>
              <span aria-hidden>▶</span> {t("cart.browseCatalog")}
            </Button>
          }
        />
      ) : (
        <div className="grid lg:grid-cols-[1fr_360px] gap-6 items-start">
          <ul className="space-y-3" aria-label={t("cart.itemsLabel")}>
            {cart.items.map((item) => {
              const busy = isItemBusy(item);
              return (
                <li key={item.cartItemId}>
                  <Panel
                    padding="none"
                    className={`flex flex-wrap sm:flex-nowrap items-center gap-4 p-4 transition-all ${
                      item.isAvailable ? "hover:panel-glow" : "opacity-60 border-neon-red/40"
                    }`}
                  >
                    <div className="w-20 h-20 shrink-0 bg-ink-800 overflow-hidden border border-line">
                      <ProductImage
                        imageUrl={item.imageUrl}
                        category={item.category}
                        alt=""
                        className={`w-full h-full object-cover ${item.isAvailable ? "" : "grayscale"}`}
                      />
                    </div>

                    <div className="flex-1 min-w-[10rem]">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <Chip tone="cyan">{item.category}</Chip>
                        {!item.isAvailable && <Chip tone="red">{t("cart.notAvailable")}</Chip>}
                      </div>
                      <h2 className="font-display font-semibold truncate">{item.productTitle}</h2>
                      <div className="font-mono text-xs text-fg-muted mt-0.5">
                        {t("cart.unitPrice", { price: formatPrice(item.unitPrice) })}
                      </div>
                    </div>

                    <div
                      className="flex items-center border border-line"
                      role="group"
                      aria-label={t("cart.quantityGroup", { title: item.productTitle })}
                    >
                      <button
                        type="button"
                        className="w-8 h-8 hover:bg-neon-cyan/10 hover:text-neon-cyan font-display text-lg leading-none transition-colors disabled:opacity-40"
                        disabled={busy || !item.isAvailable}
                        onClick={() =>
                          item.quantity > 1
                            ? updateMut.mutate({
                                id: item.cartItemId,
                                qty: item.quantity - 1,
                                title: item.productTitle,
                              })
                            : removeMut.mutate({ id: item.cartItemId, title: item.productTitle })
                        }
                        aria-label={t("cart.decrease", { title: item.productTitle })}
                      >
                        <span aria-hidden>−</span>
                      </button>
                      <span
                        className="w-10 text-center font-display font-bold text-neon-cyan"
                        aria-live="polite"
                        aria-label={t("cart.quantityValue", { count: item.quantity })}
                      >
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        className="w-8 h-8 hover:bg-neon-cyan/10 hover:text-neon-cyan font-display text-lg leading-none transition-colors disabled:opacity-40"
                        disabled={busy || !item.isAvailable}
                        onClick={() =>
                          updateMut.mutate({
                            id: item.cartItemId,
                            qty: item.quantity + 1,
                            title: item.productTitle,
                          })
                        }
                        aria-label={t("cart.increase", { title: item.productTitle })}
                      >
                        <span aria-hidden>+</span>
                      </button>
                    </div>

                    <div className="w-24 text-right font-display font-bold text-lg text-neon-cyan text-glow-cyan">
                      {formatPrice(item.lineTotal)}
                    </div>

                    {/* B10: deshabilitado mientras el DELETE esta en vuelo. */}
                    <button
                      type="button"
                      onClick={() => removeMut.mutate({ id: item.cartItemId, title: item.productTitle })}
                      disabled={busy}
                      aria-busy={busy || undefined}
                      className="min-w-[24px] min-h-[24px] px-1 text-fg-muted hover:text-neon-red font-mono text-xs uppercase tracking-widest2 disabled:opacity-40"
                      aria-label={t("cart.remove", { title: item.productTitle })}
                      title={t("common.delete")}
                    >
                      <span aria-hidden>[✕]</span>
                    </button>
                  </Panel>
                </li>
              );
            })}
          </ul>

          <Panel corners glow padding="lg" className="lg:sticky lg:top-28">
            <div aria-hidden className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan">
              {t("cart.summaryEyebrow")}
            </div>
            <h2 className="h-display text-2xl mb-4">{t("cart.summaryTitle")}</h2>

            <dl className="space-y-2 font-mono text-sm">
              <Row k={t("cart.rowItems")} v={String(totalItems)} />
              <Row k={t("cart.rowSubtotal")} v={formatPrice(cart.total)} />
              <Row k={t("cart.rowShipping")} v={t("cart.shippingFree")} tone="green" />
              <Row k={t("cart.rowTaxes")} v={t("cart.taxesIncluded")} tone="muted" />
            </dl>

            <div className="divider-neon my-4" />

            <div>
              <div className="font-mono text-[0.6rem] uppercase tracking-widest2 text-fg-dim">
                {t("cart.total")}
              </div>
              <div className="font-display font-bold text-3xl text-neon-cyan text-glow-cyan">
                {formatPrice(cart.total)}
              </div>
            </div>

            <Button
              variant="magenta"
              loading={checkoutBusy}
              loadingLabel={t("cart.processing")}
              disabled={blocked || checkoutBusy}
              onClick={startCheckout}
              className="!w-full !py-3 mt-5"
              data-testid="checkout-open"
            >
              <span aria-hidden>▶</span> {t("cart.confirm")}
            </Button>

            {blocked && (
              <p className="mt-2 font-mono text-[0.7rem] text-neon-red text-center">{t("cart.blockedHint")}</p>
            )}

            <div className="mt-3 text-center">
              <button
                type="button"
                onClick={() => navigate("/")}
                className="min-h-[24px] font-mono text-xs uppercase tracking-widest2 text-fg-muted hover:text-neon-cyan"
              >
                <span aria-hidden>← </span>
                {t("cart.keepBrowsing")}
              </button>
            </div>
          </Panel>
        </div>
      )}

      {/*
        Motor de compatibilidad: solo aparece si el carrito tiene componentes de
        PC. Con perifericos sueltos (o el carrito vacio) devuelve null solo.
      */}
      {cart.items.length > 0 && <CartBuildPanel cart={cart} />}

      {/* Mejora 1.4: paso de confirmacion antes de mover plata. */}
      <Modal
        open={confirmOpen}
        title={t("cart.modalTitle")}
        onClose={() => {
          if (!checkoutBusy) setConfirmOpen(false);
        }}
        closeOnBackdrop={!checkoutBusy}
        error={errorContent || undefined}
        onDismissError={() => setCheckoutError(null)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)} disabled={checkoutBusy}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="magenta"
              onClick={confirmCheckout}
              loading={checkoutBusy}
              loadingLabel={t("cart.processing")}
              disabled={checkoutBusy || blocked}
              data-testid="checkout-confirm"
            >
              <span aria-hidden>▶</span>{" "}
              {checkoutError
                ? t("cart.retryConfirm", { total: formatPrice(cart.total) })
                : t("cart.confirmTotal", { total: formatPrice(cart.total) })}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <ul className="divide-y divide-line/60 border border-line" aria-label={t("cart.reviewLabel")}>
            {cart.items.map((item) => (
              <li key={item.cartItemId} className="flex items-center justify-between gap-4 px-3 py-2">
                <span className="min-w-0">
                  <span className="font-display font-semibold text-sm block truncate">{item.productTitle}</span>
                  <span className="font-mono text-[0.7rem] text-fg-muted">
                    {t("cart.lineDetail", { count: item.quantity, price: formatPrice(item.unitPrice) })}
                  </span>
                </span>
                <span className="font-display font-bold text-neon-cyan shrink-0">{formatPrice(item.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between border-t border-line pt-3">
            <span className="font-display uppercase tracking-widest2 text-fg-muted text-sm">{t("cart.total")}</span>
            <span className="font-display font-black text-2xl text-neon-cyan text-glow-cyan">
              {formatPrice(cart.total)}
            </span>
          </div>
          <p className="text-fg-muted text-sm">{t("cart.modalNote")}</p>
        </div>
      </Modal>
    </div>
  );
}

function Row({ k, v, tone = "default" }: { k: string; v: string; tone?: "default" | "green" | "muted" }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-fg-muted">{k}</dt>
      <dd className={tone === "green" ? "text-neon-green" : tone === "muted" ? "text-fg-muted" : "text-fg"}>
        {v}
      </dd>
    </div>
  );
}
