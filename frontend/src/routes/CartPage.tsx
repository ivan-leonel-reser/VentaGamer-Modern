import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  checkout,
  getCart,
  removeItem,
  toCheckoutError,
  updateItem,
} from "../features/cart/cart.api";
import type { CheckoutError } from "../features/cart/cart.api";
import type { Cart } from "../features/cart/cart.types";
import { CartBuildPanel } from "../features/compatibility/CartBuildPanel";
import { useAuthStore } from "../features/auth/auth.store";
import { toErrorMessage } from "../lib/errors";
import { formatPrice } from "../lib/format";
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

const CART_KEY = ["cart"] as const;

/** Recalcula el carrito con una cantidad nueva (para el update optimista). */
function withQuantity(cart: Cart, cartItemId: number, quantity: number): Cart {
  const items = cart.items.map((item) =>
    item.cartItemId === cartItemId
      ? { ...item, quantity, lineTotal: item.unitPrice * quantity }
      : item
  );
  return { ...cart, items, total: items.reduce((sum, i) => sum + i.lineTotal, 0) };
}

export function CartPage() {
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
   * Bug M10: `+`/`−` calculaban la cantidad desde el snapshot del render, así
   * que dos clicks rápidos mandaban dos PUT con el MISMO valor (1→2, 1→2).
   * Con el update optimista la cache ya refleja 2 cuando llega el segundo
   * click, que entonces manda 3. El contador de vuelo evita, además, que una
   * respuesta vieja pise a una nueva si vuelven desordenadas.
   */
  const inFlight = useRef(0);

  const updateMut = useMutation({
    mutationFn: ({ id, qty }: { id: number; qty: number }) => updateItem(id, qty),
    onMutate: async ({ id, qty }) => {
      inFlight.current += 1;
      await queryClient.cancelQueries({ queryKey: CART_KEY });
      const previous = queryClient.getQueryData<Cart>(CART_KEY);
      if (previous) queryClient.setQueryData(CART_KEY, withQuantity(previous, id, qty));
      return { previous };
    },
    onError: (err, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(CART_KEY, context.previous);
      toast.error(toErrorMessage(err), { title: "No se pudo actualizar" });
    },
    onSettled: (data) => {
      inFlight.current = Math.max(0, inFlight.current - 1);
      if (inFlight.current > 0) return; // todavía hay PUTs en vuelo: no pisamos
      if (data) queryClient.setQueryData(CART_KEY, data);
      else queryClient.invalidateQueries({ queryKey: CART_KEY });
    },
  });

  // Bug M7: sin `onError` el DELETE fallido no decía nada y el item "no se borraba".
  const removeMut = useMutation({
    mutationFn: (id: number) => removeItem(id),
    onSuccess: (data) => {
      queryClient.setQueryData(CART_KEY, data);
      toast.success("Item eliminado del carrito");
    },
    onError: (err) => toast.error(toErrorMessage(err), { title: "No se pudo eliminar" }),
  });

  const checkoutMut = useMutation({
    mutationFn: checkout,
    onSuccess: (order) => {
      setConfirmOpen(false);
      setCheckoutError(null);
      queryClient.invalidateQueries({ queryKey: CART_KEY });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      toast.success(`Orden ${order.orderNumber} confirmada`, { title: "COMPRA OK" });
      // Mejora 1.3: el hero de celebración solo se muestra recién comprado.
      navigate(`/orders/${order.id}`, { state: { justPurchased: true } });
    },
    onError: (err) => {
      setConfirmOpen(false);
      setCheckoutError(toCheckoutError(err));
    },
  });

  if (cartQ.isLoading) {
    return (
      <div className="py-16 flex justify-center">
        <Spinner label="cargando_inventario" />
      </div>
    );
  }
  if (!cartQ.data) {
    return (
      <EmptyState
        icon="⚠"
        title="Error de sincronización"
        description="No pudimos cargar tu carrito. Probá de nuevo."
        action={
          <Button variant="primary" onClick={() => cartQ.refetch()}>
            ↻ Reintentar
          </Button>
        }
      />
    );
  }

  const cart = cartQ.data;
  const totalItems = cart.items.reduce((s, i) => s + i.quantity, 0);
  // Contrato nuevo (M1): un item con isAvailable=false hace fallar el checkout
  // entero con 409, así que lo bloqueamos acá con un mensaje entendible.
  const unavailable = cart.items.filter((i) => !i.isAvailable);
  const blocked = unavailable.length > 0;

  function startCheckout() {
    if (checkoutMut.isPending || blocked) return;
    setCheckoutError(null);
    setConfirmOpen(true);
  }

  function confirmCheckout() {
    // B4: dos clicks en el mismo tick despachaban dos POST /orders/checkout.
    if (checkoutMut.isPending) return;
    checkoutMut.mutate();
  }

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="// INVENTARIO_TEMPORAL"
        title="Tu carrito"
        subtitle={
          cart.items.length > 0
            ? `${totalItems} ${totalItems === 1 ? "item" : "items"} · listo para checkout`
            : "Vacío. Explorá el catálogo para empezar a sumar."
        }
      />

      {checkoutError && (
        <div className="space-y-2">
          <ErrorBanner
            tag="CHECKOUT"
            message={checkoutError.message}
            onDismiss={() => setCheckoutError(null)}
          />
          {checkoutError.products.length > 0 && (
            <ul className="border border-neon-red/40 bg-neon-red/5 px-4 py-2 font-mono text-xs text-neon-red space-y-1">
              {checkoutError.products.map((p) => (
                <li key={p}>· {p}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {blocked && (
        <ErrorBanner
          tag="BLOQUEADO"
          message={
            <>
              {unavailable.length === 1
                ? "Un producto de tu carrito ya no está disponible"
                : `${unavailable.length} productos de tu carrito ya no están disponibles`}
              : {unavailable.map((i) => i.productTitle).join(" · ")}. Eliminalos para
              poder confirmar la compra.
            </>
          }
        />
      )}

      {cart.items.length === 0 ? (
        <EmptyState
          icon="∅"
          title="Carrito vacío"
          description="No hay loot agregado todavía. Andá al catálogo y elegí tu próximo upgrade."
          action={
            <Button variant="primary" onClick={() => navigate("/")}>
              ▶ Ver catálogo
            </Button>
          }
        />
      ) : (
        <div className="grid lg:grid-cols-[1fr_360px] gap-6 items-start">
          <div className="space-y-3">
            {cart.items.map((item) => {
              const busy =
                removeMut.isPending && removeMut.variables === item.cartItemId;
              return (
                <Panel
                  key={item.cartItemId}
                  padding="none"
                  className={`flex flex-wrap sm:flex-nowrap items-center gap-4 p-4 transition-all ${
                    item.isAvailable
                      ? "hover:panel-glow"
                      : "opacity-60 border-neon-red/40"
                  }`}
                >
                  <div className="w-20 h-20 shrink-0 bg-ink-800 overflow-hidden border border-line">
                    <ProductImage
                      imageUrl={item.imageUrl}
                      category={item.category}
                      alt={item.productTitle}
                      className={`w-full h-full object-cover ${
                        item.isAvailable ? "" : "grayscale"
                      }`}
                    />
                  </div>

                  <div className="flex-1 min-w-[10rem]">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <Chip tone="cyan">{item.category}</Chip>
                      {!item.isAvailable && <Chip tone="red">No disponible</Chip>}
                    </div>
                    <h3 className="font-display font-semibold truncate">
                      {item.productTitle}
                    </h3>
                    <div className="font-mono text-xs text-fg-muted mt-0.5">
                      UNIT · {formatPrice(item.unitPrice)}
                    </div>
                  </div>

                  <div className="flex items-center border border-line">
                    <button
                      type="button"
                      className="w-8 h-8 hover:bg-neon-cyan/10 hover:text-neon-cyan font-display text-lg leading-none transition-colors disabled:opacity-40"
                      disabled={busy || !item.isAvailable}
                      onClick={() =>
                        item.quantity > 1
                          ? updateMut.mutate({
                              id: item.cartItemId,
                              qty: item.quantity - 1,
                            })
                          : removeMut.mutate(item.cartItemId)
                      }
                      aria-label={`Restar una unidad de ${item.productTitle}`}
                    >
                      −
                    </button>
                    <span className="w-10 text-center font-display font-bold text-neon-cyan">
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
                        })
                      }
                      aria-label={`Sumar una unidad de ${item.productTitle}`}
                    >
                      +
                    </button>
                  </div>

                  <div className="w-24 text-right font-display font-bold text-lg text-neon-cyan text-glow-cyan">
                    {formatPrice(item.lineTotal)}
                  </div>

                  <button
                    type="button"
                    onClick={() => removeMut.mutate(item.cartItemId)}
                    disabled={busy}
                    className="text-fg-muted hover:text-neon-red font-mono text-xs uppercase tracking-widest2 disabled:opacity-40"
                    aria-label={`Eliminar ${item.productTitle} del carrito`}
                    title="Eliminar"
                  >
                    [✕]
                  </button>
                </Panel>
              );
            })}
          </div>

          <Panel corners glow padding="lg" className="lg:sticky lg:top-28">
            <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan">
              // RESUMEN
            </div>
            <h2 className="h-display text-2xl mb-4">Checkout</h2>

            <div className="space-y-2 font-mono text-sm">
              <Row k="Items" v={totalItems.toString()} />
              <Row k="Subtotal" v={formatPrice(cart.total)} />
              <Row k="Envío" v="LIVE · gratis" tone="green" />
              <Row k="Impuestos" v="incluido" tone="muted" />
            </div>

            <div className="divider-neon my-4" />

            <div className="flex items-end justify-between">
              <div>
                <div className="font-mono text-[0.6rem] uppercase tracking-widest2 text-fg-dim">
                  TOTAL
                </div>
                <div className="font-display font-bold text-3xl text-neon-cyan text-glow-cyan">
                  {formatPrice(cart.total)}
                </div>
              </div>
            </div>

            <Button
              variant="magenta"
              loading={checkoutMut.isPending}
              disabled={blocked}
              onClick={startCheckout}
              className="!w-full !py-3 mt-5"
            >
              {checkoutMut.isPending ? "PROCESANDO..." : "▶ CONFIRMAR COMPRA"}
            </Button>

            {blocked && (
              <p className="mt-2 font-mono text-[0.65rem] text-neon-red text-center">
                sacá los items no disponibles para continuar
              </p>
            )}

            <div className="mt-3 text-center">
              <button
                type="button"
                onClick={() => navigate("/")}
                className="font-mono text-xs uppercase tracking-widest2 text-fg-muted hover:text-neon-cyan"
              >
                ← seguir explorando
              </button>
            </div>
          </Panel>
        </div>
      )}

      {/*
        Motor de compatibilidad: solo aparece si el carrito tiene componentes de
        PC. Con periféricos sueltos (o el carrito vacío) devuelve null solo.
      */}
      {cart.items.length > 0 && <CartBuildPanel cart={cart} />}

      {/* Mejora 1.4: paso de confirmación antes de mover plata. */}
      <Modal
        open={confirmOpen}
        title="CONFIRMAR COMPRA"
        onClose={() => setConfirmOpen(false)}
        closeOnBackdrop={!checkoutMut.isPending}
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => setConfirmOpen(false)}
              disabled={checkoutMut.isPending}
            >
              Cancelar
            </Button>
            <Button
              variant="magenta"
              onClick={confirmCheckout}
              loading={checkoutMut.isPending}
            >
              ▶ Confirmar {formatPrice(cart.total)}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div
            aria-hidden
            className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-magenta"
          >
            // REVISION_FINAL
          </div>
          <ul className="divide-y divide-line/60 border border-line">
            {cart.items.map((item) => (
              <li
                key={item.cartItemId}
                className="flex items-center justify-between gap-4 px-3 py-2"
              >
                <span className="min-w-0">
                  <span className="font-display font-semibold text-sm block truncate">
                    {item.productTitle}
                  </span>
                  <span className="font-mono text-[0.7rem] text-fg-muted">
                    {item.quantity} × {formatPrice(item.unitPrice)}
                  </span>
                </span>
                <span className="font-display font-bold text-neon-cyan shrink-0">
                  {formatPrice(item.lineTotal)}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between border-t border-line pt-3">
            <span className="font-display uppercase tracking-widest2 text-fg-muted text-sm">
              Total
            </span>
            <span className="font-display font-black text-2xl text-neon-cyan text-glow-cyan">
              {formatPrice(cart.total)}
            </span>
          </div>
          <p className="text-fg-muted text-sm">
            Se descuenta el stock y se genera la orden con su comprobante PDF.
          </p>
        </div>
      </Modal>
    </div>
  );
}

function Row({
  k,
  v,
  tone = "default",
}: {
  k: string;
  v: string;
  tone?: "default" | "green" | "muted";
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-fg-muted">{k}</span>
      <span
        className={
          tone === "green"
            ? "text-neon-green"
            : tone === "muted"
            ? "text-fg-dim"
            : "text-fg"
        }
      >
        {v}
      </span>
    </div>
  );
}
