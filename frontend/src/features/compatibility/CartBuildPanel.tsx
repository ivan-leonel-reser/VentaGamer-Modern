import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Chip } from "../../components/ui/Chip";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { Spinner } from "../../components/ui/Spinner";
import { queryKeys } from "../../lib/queryKeys";
import type { Cart } from "../cart/cart.types";
import { useAddToCart } from "../cart/useAddToCart";
import { expandByQuantity } from "./expandByQuantity";
import { getRecommendations } from "./compatibility.api";
import { categoryToComponentType, componentTypeLabel, isBuildComponent } from "./componentTypes";
import { OptionCard, ProfileSummary } from "./OptionCard";

/**
 * Producto "foco" de las recomendaciones.
 *
 * `GET /compatibility/recommendations` exige un `productId` (sin el responde
 * 400). Elegimos el componente de PC agregado mas recientemente — el
 * `cartItemId` es identity, asi que el mayor es el ultimo — porque es el que
 * el usuario acaba de tocar: "agregue una RAM DDR4, ¿ahora que?".
 *
 * El tipo se deduce de la categoria (el `CartItemDto` no trae `spec`); el
 * mapa categoria→tipo es 1:1 con el seed y las categorias legacy dan `null`,
 * asi que un carrito de puros perifericos no dispara ninguna request.
 */
function pickFocusProductId(cart: Cart): number | null {
  const buildItems = cart.items.filter((item) => isBuildComponent(categoryToComponentType(item.category)));
  if (buildItems.length === 0) return null;
  return buildItems.reduce((latest, item) => (item.cartItemId > latest.cartItemId ? item : latest)).productId;
}

/**
 * Panel "Completa tu build" (§5).
 *
 * Le pasa TODO el carrito al motor, asi que las restricciones se acumulan: con
 * una RAM DDR4 sola aparecen los mothers DDR4 de los dos sockets; en cuanto se
 * agrega uno LGA1700, los CPU sugeridos se achican a LGA1700. Como el
 * `queryKey` incluye los ids del carrito, agregar algo refetchea solo.
 */
export function CartBuildPanel({ cart }: { cart: Cart }) {
  const { t } = useTranslation();
  const { add, isPending, pendingProductId } = useAddToCart();

  const focusProductId = pickFocusProductId(cart);
  // Repetir un id = otra unidad (2 kits de RAM, 2 NVMe): el carrito va
  // expandido por cantidad, con el tope que acepta el backend.
  const cartProductIds = expandByQuantity(cart.items);
  const cartKey = cartProductIds.join(",");

  const recommendationsQ = useQuery({
    queryKey: queryKeys.compatibility.recommendations(focusProductId, cartKey),
    queryFn: () => getRecommendations({ productId: focusProductId as number, cart: cartProductIds }),
    enabled: focusProductId !== null,
    // Al agregar un componente cambia el queryKey: sin esto el panel entero
    // parpadea a "cargando" en vez de estrecharse en el lugar.
    placeholderData: (previous) => previous,
    staleTime: 30_000,
  });

  if (focusProductId === null) return null;

  const data = recommendationsQ.data;
  const groups = data ? [...data.groups].sort((a, b) => a.priority - b.priority) : [];
  const conflicts = data?.conflicts ?? [];

  // Build completa y sin conflictos ⇒ no hay nada que sugerir.
  if (data && groups.length === 0 && conflicts.length === 0) {
    return (
      <section className="panel corners p-5 flex flex-wrap items-center gap-3" aria-labelledby="build-complete-title">
        <h2 id="build-complete-title" className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-green">
          {t("compat.panel.completeTitle")}
        </h2>
        <p className="text-sm text-fg-muted flex-1 min-w-[14rem]">{t("compat.panel.completeDescription")}</p>
        <ProfileSummary profile={data.profile} />
      </section>
    );
  }

  return (
    <section className="panel corners overflow-hidden" aria-labelledby="build-panel-title">
      <header className="px-5 py-3 border-b border-line bg-ink-700/40 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div aria-hidden className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-magenta">
            {t("compat.panel.eyebrow")}
          </div>
          <h2 id="build-panel-title" className="h-display text-xl mt-0.5">
            {t("compat.panel.title")}
          </h2>
        </div>
        <div className="flex items-center gap-3">
          {recommendationsQ.isFetching && <Spinner label={t("compat.panel.recalculating")} />}
          {data && data.missingTypes.length > 0 && (
            <Chip tone="magenta">{t("compat.panel.missingTypes", { count: data.missingTypes.length })}</Chip>
          )}
          <Link to="/build" className="btn btn-ghost btn-sm">
            {t("compat.panel.guided")} <span aria-hidden>→</span>
          </Link>
        </div>
      </header>

      <div className="p-5 space-y-5">
        {recommendationsQ.isError && (
          <ErrorBanner
            tag={t("compat.tag")}
            error={recommendationsQ.error}
            onRetry={() => void recommendationsQ.refetch()}
          />
        )}

        {/* §2.3: conflictos ACTIVOS entre lo que ya esta en el carrito. */}
        {conflicts.length > 0 && (
          <div role="alert" className="border border-neon-red/60 bg-neon-red/5 px-4 py-3">
            <div className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-red mb-1.5">
              {t("compat.panel.conflicts")}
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
            <Spinner label={t("compat.panel.calculating")} />
          </div>
        )}

        {groups.map((group, index) => (
          <div key={String(group.componentType)} className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 border-b border-line/60 pb-1.5">
              <h3 className="font-display font-bold text-sm uppercase tracking-widest2 text-neon-cyan">
                {group.componentType ? componentTypeLabel(group.componentType) : group.label}
              </h3>
              {index === 0 && <Chip tone="magenta">{t("compat.panel.startHere")}</Chip>}
              <span className="ml-auto font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-muted">
                {t("compat.panel.compatibleOptions", { count: group.options.length })}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {group.options.slice(0, 3).map((option) => (
                <OptionCard
                  key={option.productId}
                  option={option}
                  onAction={(picked) => add({ productId: picked.productId, title: picked.title })}
                  busy={pendingProductId === option.productId}
                  disabled={isPending}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
