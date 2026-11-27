import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Chip } from "../../components/ui/Chip";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { Spinner } from "../../components/ui/Spinner";
import { useToast } from "../../components/ui/toastContext";
import { toErrorMessage } from "../../lib/errors";
import { addItem } from "../cart/cart.api";
import type { Cart } from "../cart/cart.types";
import { getRecommendations } from "./compatibility.api";
import type { CompatibilityOption } from "./compatibility.types";
import { categoryToComponentType, isBuildComponent } from "./componentTypes";
import { OptionCard, ProfileSummary } from "./OptionCard";

const CART_KEY = ["cart"] as const;

/**
 * Producto "foco" de las recomendaciones.
 *
 * `GET /compatibility/recommendations` exige un `productId` (sin él responde
 * 400). Elegimos el componente de PC agregado más recientemente — el
 * `cartItemId` es identity, así que el mayor es el último — porque es el que
 * el usuario acaba de tocar: "agregué una RAM DDR4, ¿ahora qué?".
 *
 * El tipo se deduce de la categoría (el `CartItemDto` no trae `spec`); el
 * mapa categoría→tipo es 1:1 con el seed y las categorías legacy dan `null`,
 * así que un carrito de puros periféricos no dispara ninguna request.
 */
function pickFocusProductId(cart: Cart): number | null {
  const buildItems = cart.items.filter((item) =>
    isBuildComponent(categoryToComponentType(item.category))
  );
  if (buildItems.length === 0) return null;
  return buildItems.reduce((latest, item) =>
    item.cartItemId > latest.cartItemId ? item : latest
  ).productId;
}

/**
 * Panel "Completá tu build" (§5).
 *
 * Le pasa TODO el carrito al motor, así que las restricciones se acumulan: con
 * una RAM DDR4 sola aparecen los mothers DDR4 de los dos sockets; en cuanto se
 * agrega uno LGA1700, los CPU sugeridos se achican a LGA1700. Como el
 * `queryKey` incluye los ids del carrito, agregar algo refetchea solo.
 */
export function CartBuildPanel({ cart }: { cart: Cart }) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const focusProductId = pickFocusProductId(cart);
  const cartProductIds = cart.items.map((item) => item.productId);
  const cartKey = cartProductIds.join(",");

  const recommendationsQ = useQuery({
    queryKey: ["compatibility", "recommendations", focusProductId, cartKey],
    queryFn: () =>
      getRecommendations({
        productId: focusProductId as number,
        cart: cartProductIds,
      }),
    enabled: focusProductId !== null,
    // Al agregar un componente cambia el queryKey: sin esto el panel entero
    // parpadea a "cargando" en vez de estrecharse en el lugar.
    placeholderData: (previous) => previous,
    staleTime: 30_000,
  });

  const addMut = useMutation({
    mutationFn: (option: CompatibilityOption) => addItem(option.productId, 1),
    onSuccess: (updatedCart, option) => {
      queryClient.setQueryData(CART_KEY, updatedCart);
      toast.success(`${option.title} sumado al armado`, { title: "BUILD" });
    },
    onError: (err) => toast.error(toErrorMessage(err), { title: "BUILD" }),
  });

  if (focusProductId === null) return null;

  const data = recommendationsQ.data;
  const groups = data ? [...data.groups].sort((a, b) => a.priority - b.priority) : [];
  const conflicts = data?.conflicts ?? [];

  // Build completa y sin conflictos ⇒ no hay nada que sugerir.
  if (data && groups.length === 0 && conflicts.length === 0) {
    return (
      <section className="panel corners p-5 flex flex-wrap items-center gap-3">
        <span className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-green">
          // BUILD_COMPLETA
        </span>
        <p className="text-sm text-fg-muted flex-1 min-w-[14rem]">
          Tenés todos los componentes esenciales y el motor no detectó
          incompatibilidades.
        </p>
        <ProfileSummary profile={data.profile} />
      </section>
    );
  }

  return (
    <section className="panel corners overflow-hidden">
      <header className="px-5 py-3 border-b border-line bg-ink-700/40 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-magenta">
            // COMPLETA_TU_BUILD
          </div>
          <h2 className="h-display text-xl mt-0.5">Te falta para armar la PC</h2>
        </div>
        <div className="flex items-center gap-3">
          {recommendationsQ.isFetching && <Spinner label="recalculando" />}
          {data && data.missingTypes.length > 0 && (
            <Chip tone="magenta">
              {data.missingTypes.length}{" "}
              {data.missingTypes.length === 1 ? "tipo faltante" : "tipos faltantes"}
            </Chip>
          )}
          <Link to="/build" className="btn btn-ghost btn-sm">
            armador guiado →
          </Link>
        </div>
      </header>

      <div className="p-5 space-y-5">
        {recommendationsQ.isError && (
          <ErrorBanner
            tag="COMPAT"
            error={recommendationsQ.error}
            onRetry={() => recommendationsQ.refetch()}
          />
        )}

        {/* §2.3: conflictos ACTIVOS entre lo que ya está en el carrito. */}
        {conflicts.length > 0 && (
          <div
            role="alert"
            className="border border-neon-red/60 bg-neon-red/5 px-4 py-3"
          >
            <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-red mb-1.5">
              [CONFLICTO] lo que tenés en el carrito no encaja entre sí
            </div>
            <ul className="space-y-1">
              {conflicts.map((conflict) => (
                <li key={conflict} className="text-sm text-neon-red flex gap-2">
                  <span aria-hidden>✕</span>
                  <span className="min-w-0">{conflict}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {data && <ProfileSummary profile={data.profile} />}

        {recommendationsQ.isLoading && (
          <div className="py-10 flex justify-center">
            <Spinner label="calculando_compatibilidad" />
          </div>
        )}

        {groups.map((group, index) => (
          <div key={String(group.componentType)} className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 border-b border-line/60 pb-1.5">
              <h3 className="font-display font-bold text-sm uppercase tracking-widest2 text-neon-cyan">
                {group.label}
              </h3>
              {index === 0 && <Chip tone="magenta">empezá por acá</Chip>}
              <span className="ml-auto font-mono text-[0.6rem] uppercase tracking-widest2 text-fg-dim">
                {group.options.length}{" "}
                {group.options.length === 1 ? "opción" : "opciones"} compatibles
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {group.options.slice(0, 3).map((option) => (
                <OptionCard
                  key={option.productId}
                  option={option}
                  onAction={(picked) => addMut.mutate(picked)}
                  busy={
                    addMut.isPending && addMut.variables?.productId === option.productId
                  }
                  disabled={addMut.isPending}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
