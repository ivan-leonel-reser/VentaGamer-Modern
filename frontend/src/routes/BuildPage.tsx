import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { Field } from "../components/ui/Field";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { ProductImage } from "../components/ui/ProductImage";
import { Spinner } from "../components/ui/Spinner";
import { StatTile } from "../components/ui/StatTile";
import { useToast } from "../components/ui/toastContext";
import { useAuthStore } from "../features/auth/auth.store";
import { addItem, getCart } from "../features/cart/cart.api";
import {
  buildPc,
  checkBuild,
  getCandidates,
  getUseCases,
} from "../features/compatibility/compatibility.api";
import type {
  BuildItem,
  ComponentType,
  RuleViolation,
} from "../features/compatibility/compatibility.types";
import {
  BUILD_STEP_ORDER,
  COMPONENT_TYPE_SHORT,
  componentTypeCategory,
  componentTypeLabel,
  labelForUseCase,
} from "../features/compatibility/componentTypes";
import { OptionCard, ProfileSummary } from "../features/compatibility/OptionCard";
import { toErrorMessage } from "../lib/errors";
import { formatPrice } from "../lib/format";

type Mode = "presupuesto" | "pasos";

const DEFAULT_USE_CASE = "gaming1080";

/* ================================================================== *
 * Piezas compartidas
 * ================================================================== */

/** Fila de un componente elegido (misma pinta en los dos modos). */
function BuildItemRow({ item }: { item: BuildItem }) {
  return (
    <li className="flex items-start gap-3 px-4 py-3 border-b border-line/60 last:border-b-0">
      <Link
        to={`/product/${item.productId}`}
        className="w-12 h-12 shrink-0 border border-line bg-ink-800 overflow-hidden"
        aria-label={`Ver ficha de ${item.title}`}
      >
        <ProductImage
          imageUrl={item.imageUrl}
          category={componentTypeCategory(item.componentType)}
          alt={item.title}
          className="w-full h-full object-cover"
        />
      </Link>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip tone="cyan">{componentTypeLabel(item.componentType)}</Chip>
          {item.alreadyOwned && <Chip tone="green">ya lo tenés</Chip>}
        </div>
        <Link
          to={`/product/${item.productId}`}
          className="font-display font-semibold text-sm hover:text-neon-cyan transition-colors block mt-1"
        >
          {item.title}
        </Link>
        <p className="text-xs text-fg-muted leading-snug mt-0.5">{item.reason}</p>
      </div>

      <div className="text-right shrink-0">
        <div
          className={`font-display font-bold ${
            item.alreadyOwned ? "text-fg-dim line-through" : "text-neon-cyan"
          }`}
        >
          {formatPrice(item.price)}
        </div>
      </div>
    </li>
  );
}

/**
 * Violaciones (rojo) o advertencias (ámbar) que devuelve el motor.
 *
 * Las clases van literales a propósito: Tailwind escanea el fuente y una
 * interpolación tipo `border-${color}` no genera CSS.
 */
const RULE_TONE = {
  red: {
    box: "border-neon-red/50 bg-neon-red/5",
    text: "text-neon-red",
  },
  yellow: {
    box: "border-neon-yellow/50 bg-neon-yellow/5",
    text: "text-neon-yellow",
  },
} as const;

function RuleList({
  rules,
  tone,
  title,
}: {
  rules: RuleViolation[];
  tone: "red" | "yellow";
  title: string;
}) {
  if (rules.length === 0) return null;
  const styles = RULE_TONE[tone];
  return (
    <div
      role={tone === "red" ? "alert" : undefined}
      className={`border px-4 py-3 ${styles.box}`}
    >
      <div
        className={`font-mono text-[0.65rem] uppercase tracking-widest2 mb-1.5 ${styles.text}`}
      >
        {title}
      </div>
      <ul className="space-y-1.5">
        {rules.map((rule) => (
          <li
            key={`${rule.code}-${rule.message}`}
            className="flex items-start gap-2 text-sm"
          >
            <Chip tone={tone}>{rule.code}</Chip>
            <span className={`min-w-0 ${styles.text}`}>{rule.message}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * "Agregar todo al carrito".
 *
 * `POST /cart/items` es de a uno, así que la mutación encadena los adds y se
 * queda con el último carrito (que ya viene completo) para no invalidar.
 */
function useAddAllToCart() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);

  const mutation = useMutation({
    mutationFn: async (productIds: number[]) => {
      let cart = null;
      for (const productId of productIds) {
        cart = await addItem(productId, 1);
      }
      return cart;
    },
    onSuccess: (cart, productIds) => {
      if (cart) queryClient.setQueryData(["cart"], cart);
      toast.success(`${productIds.length} componentes agregados al carrito`, {
        title: "BUILD",
      });
      navigate("/cart");
    },
    onError: (err) => toast.error(toErrorMessage(err), { title: "BUILD" }),
  });

  function addAll(productIds: number[]) {
    if (productIds.length === 0) return;
    if (!user) {
      const returnTo = `${location.pathname}${location.search}`;
      navigate(`/login?return=${encodeURIComponent(returnTo)}`);
      return;
    }
    if (!hasPermission("cart.use")) {
      toast.error("Tu rol no puede comprar", { title: "CARRITO" });
      return;
    }
    mutation.mutate(productIds);
  }

  return { addAll, pending: mutation.isPending };
}

/* ================================================================== *
 * Modo 1 — por presupuesto
 * ================================================================== */

function BudgetMode({
  params,
  setParam,
}: {
  params: URLSearchParams;
  setParam: (next: Record<string, string | undefined>) => void;
}) {
  const budget = Number(params.get("budget") ?? "") || 0;
  const useCase = params.get("useCase") ?? DEFAULT_USE_CASE;
  const useOwned = params.get("owned") === "1";

  const [budgetInput, setBudgetInput] = useState(budget > 0 ? String(budget) : "");
  const { addAll, pending } = useAddAllToCart();

  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canUseCart = !!user && hasPermission("cart.use");

  const useCasesQ = useQuery({
    queryKey: ["compatibility", "use-cases"],
    queryFn: getUseCases,
    staleTime: Infinity,
  });

  const cartQ = useQuery({
    queryKey: ["cart"],
    queryFn: getCart,
    enabled: canUseCart,
  });
  const cartItems = cartQ.data?.items ?? [];
  const ownedIds = useOwned ? cartItems.map((item) => item.productId) : [];

  const buildQ = useQuery({
    queryKey: ["compatibility", "build", budget, useCase, ownedIds.join(",")],
    queryFn: () => buildPc({ budget, useCase, ownedProductIds: ownedIds }),
    enabled: budget > 0,
  });

  const build = buildQ.data;
  const toBuy = build?.items.filter((item) => !item.alreadyOwned) ?? [];

  return (
    <div className="space-y-6">
      <Panel corners padding="lg">
        <form
          className="flex flex-wrap gap-4 items-end"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = Number(budgetInput);
            setParam({
              budget: Number.isFinite(parsed) && parsed > 0 ? String(parsed) : undefined,
              useCase,
            });
          }}
        >
          <Field
            label="Presupuesto"
            hint="en la moneda del catálogo"
            className="min-w-[180px]"
          >
            {(control) => (
              <input
                {...control}
                type="number"
                min={1}
                // step="any": con un step numerico el navegador exige que el valor caiga
                // justo en la grilla min + n*step, y rechazaba montos redondos como 1200.
                step="any"
                inputMode="decimal"
                placeholder="1200"
                value={budgetInput}
                onChange={(event) => setBudgetInput(event.target.value)}
                className="input"
              />
            )}
          </Field>

          <Field label="Para qué la querés" className="min-w-[220px]">
            <select
              value={useCase}
              onChange={(event) => setParam({ useCase: event.target.value })}
              className="input"
            >
              {(useCasesQ.data ?? [DEFAULT_USE_CASE]).map((key) => (
                <option key={key} value={key}>
                  {labelForUseCase(key)}
                </option>
              ))}
            </select>
          </Field>

          <Button variant="primary" type="submit" loading={buildQ.isFetching}>
            ▶ Armar build
          </Button>

          {canUseCart && cartItems.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-fg-muted pb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={useOwned}
                onChange={(event) =>
                  setParam({ owned: event.target.checked ? "1" : undefined })
                }
                className="accent-[color:var(--neon-cyan)] w-4 h-4"
              />
              Usar lo que ya tengo en el carrito ({cartItems.length})
            </label>
          )}
        </form>
      </Panel>

      {buildQ.isError && (
        <ErrorBanner
          tag="BUILD"
          error={buildQ.error}
          onRetry={() => buildQ.refetch()}
        />
      )}

      {budget <= 0 && (
        <EmptyState
          icon="◈"
          title="Decinos cuánto tenés"
          description="Poné un presupuesto y para qué vas a usar la PC. El motor arma la build completa respetando todas las reglas de compatibilidad."
        />
      )}

      {buildQ.isLoading && (
        <div className="py-16 flex justify-center">
          <Spinner label="armando_build" />
        </div>
      )}

      {build && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatTile label="Total" value={formatPrice(build.total)} />
            <StatTile
              label="Sobrante"
              value={formatPrice(build.remaining)}
              tone={build.remaining >= 0 ? "green" : "red"}
              hint={`de ${formatPrice(build.budget)}`}
            />
            <StatTile
              label="Consumo"
              value={`${build.estimatedWatts} W`}
              tone="magenta"
              hint="CPU + GPU + 75 W"
            />
            <StatTile
              label="Fuente sugerida"
              value={`${build.recommendedPsuWatts} W`}
              hint="con el margen de R11"
            />
          </div>

          <Panel padding="none" className="overflow-hidden">
            <div className="px-4 py-3 border-b border-line bg-ink-700/40 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan">
                  // {labelForUseCase(build.useCase).toUpperCase()}
                </div>
                <p className="text-sm text-fg-muted mt-0.5">{build.summary}</p>
              </div>
              <Button
                variant="magenta"
                loading={pending}
                disabled={toBuy.length === 0}
                onClick={() => addAll(toBuy.map((item) => item.productId))}
              >
                ▶ Agregar todo al carrito ({toBuy.length})
              </Button>
            </div>
            <ul>
              {build.items.map((item) => (
                <BuildItemRow key={item.productId} item={item} />
              ))}
            </ul>
          </Panel>

          {build.missingTypes.length > 0 && (
            <ErrorBanner
              tag="INCOMPLETA"
              message={`Con ese presupuesto no entra: ${build.missingTypes
                .map((type) => componentTypeLabel(type))
                .join(" · ")}. Subilo un poco y probá de nuevo.`}
            />
          )}

          <RuleList
            rules={build.violations}
            tone="red"
            title="[INCOMPATIBLE] reglas que no se cumplen"
          />
          <RuleList
            rules={build.warnings}
            tone="yellow"
            title="[AVISO] entra, pero justo"
          />

          {build.notes.length > 0 && (
            <Panel padding="md">
              <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-fg-muted mb-2">
                // COMO_LO_ARME{" "}
                {build.repairIterations > 0 &&
                  `· ${build.repairIterations} reparaciones`}
              </div>
              <ul className="space-y-1 text-sm text-fg-muted">
                {build.notes.map((note, index) => (
                  <li key={`${note}-${index}`}>· {note}</li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}

/* ================================================================== *
 * Modo 2 — paso a paso
 * ================================================================== */

/** `picks` es posicional: el índice es el paso, `0` = salteado. */
function parsePicks(raw: string | null): number[] {
  const values = (raw ?? "").split(",").map((value) => Number(value) || 0);
  return BUILD_STEP_ORDER.map((_, index) => values[index] ?? 0);
}

function serializePicks(picks: number[]): string | undefined {
  const trimmed = [...picks];
  while (trimmed.length > 0 && trimmed[trimmed.length - 1] === 0) trimmed.pop();
  return trimmed.length > 0 ? trimmed.join(",") : undefined;
}

function StepMode({
  params,
  setParam,
}: {
  params: URLSearchParams;
  setParam: (next: Record<string, string | undefined>) => void;
}) {
  const picks = parsePicks(params.get("picks"));
  const rawStep = Number(params.get("step") ?? "0");
  const step = Math.min(
    BUILD_STEP_ORDER.length,
    Math.max(0, Number.isFinite(rawStep) ? Math.trunc(rawStep) : 0)
  );
  const done = step >= BUILD_STEP_ORDER.length;

  const context = picks.filter((id) => id > 0);
  const currentType: ComponentType | undefined = BUILD_STEP_ORDER[step];
  const { addAll, pending } = useAddAllToCart();

  // Contexto acumulado: cada paso filtra con TODO lo elegido antes (§2.2).
  const candidatesQ = useQuery({
    queryKey: ["compatibility", "candidates", currentType, context.join(",")],
    queryFn: () =>
      getCandidates({ type: currentType as ComponentType, context, take: 12 }),
    enabled: !done && !!currentType,
  });

  // El check da los títulos de lo elegido (para el riel) + consumo en vivo.
  const checkQ = useQuery({
    queryKey: ["compatibility", "check", context.join(",")],
    queryFn: () => checkBuild(context),
    enabled: context.length > 0,
  });
  const check = checkQ.data;

  const itemByType = new Map(
    (check?.items ?? []).map((item) => [String(item.componentType), item])
  );

  function choose(productId: number) {
    const next = [...picks];
    next[step] = productId;
    setParam({ picks: serializePicks(next), step: String(step + 1) });
  }

  function goToStep(target: number) {
    setParam({ step: String(target) });
  }

  function skip() {
    const next = [...picks];
    next[step] = 0;
    setParam({ picks: serializePicks(next), step: String(step + 1) });
  }

  function reset() {
    setParam({ picks: undefined, step: undefined });
  }

  const chosenCount = context.length;
  const progress = Math.round(
    ((done ? BUILD_STEP_ORDER.length : step) / BUILD_STEP_ORDER.length) * 100
  );

  return (
    <div className="space-y-6">
      {/* Barra de progreso + consumo en vivo */}
      <Panel corners padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan">
            // PASO {Math.min(step + 1, BUILD_STEP_ORDER.length)} DE{" "}
            {BUILD_STEP_ORDER.length} · {chosenCount} elegidos
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
            <span className="text-fg-muted">
              consumo{" "}
              <span className="text-neon-magenta font-bold">
                {check?.estimatedWatts ?? 0} W
              </span>
            </span>
            <span className="text-fg-muted">
              fuente sugerida{" "}
              <span className="text-neon-cyan font-bold">
                {check?.recommendedPsuWatts ?? 0} W
              </span>
            </span>
            <span className="text-fg-muted">
              subtotal{" "}
              <span className="text-neon-cyan font-bold">
                {formatPrice(check?.total ?? 0)}
              </span>
            </span>
            {checkQ.isFetching && <Spinner label="" />}
          </div>
        </div>

        <div
          className="h-1.5 bg-ink-800 border border-line overflow-hidden"
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Progreso del armado"
        >
          <div
            className="h-full bg-gradient-to-r from-neon-cyan to-neon-magenta transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* Riel de pasos: se puede volver a cualquiera */}
        <div className="flex flex-wrap gap-1.5">
          {BUILD_STEP_ORDER.map((type, index) => {
            const item = itemByType.get(type);
            const active = !done && index === step;
            const tone = active ? "magenta" : item ? "green" : "muted";
            return (
              <button
                key={type}
                type="button"
                onClick={() => goToStep(index)}
                className={`chip ${
                  tone === "magenta"
                    ? "chip-magenta"
                    : tone === "green"
                    ? "chip-green"
                    : "chip-muted"
                } max-w-[16rem]`}
                aria-current={active ? "step" : undefined}
              >
                <span className="truncate">
                  {COMPONENT_TYPE_SHORT[type]}
                  {item ? ` · ${item.title}` : ""}
                </span>
              </button>
            );
          })}
        </div>

        {check && <ProfileSummary profile={check.profile} />}
      </Panel>

      <RuleList
        rules={check?.violations ?? []}
        tone="red"
        title="[INCOMPATIBLE] revisá lo que elegiste"
      />
      <RuleList
        rules={check?.warnings ?? []}
        tone="yellow"
        title="[AVISO] entra, pero justo"
      />

      {/* Paso actual */}
      {!done && currentType && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-2">
            <div>
              <h2 className="h-display text-2xl">
                {componentTypeLabel(currentType)}
              </h2>
              <p className="text-sm text-fg-muted">
                {context.length === 0
                  ? "Arrancá por acá: todavía no hay restricciones."
                  : "Solo se listan los que pasan todas las reglas contra lo ya elegido."}
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={step === 0}
                onClick={() => goToStep(step - 1)}
              >
                ← atrás
              </Button>
              <Button variant="ghost" size="sm" onClick={skip}>
                saltar →
              </Button>
            </div>
          </div>

          {candidatesQ.isLoading && (
            <div className="py-12 flex justify-center">
              <Spinner label="buscando_compatibles" />
            </div>
          )}

          {candidatesQ.isError && (
            <ErrorBanner
              tag="COMPAT"
              error={candidatesQ.error}
              onRetry={() => candidatesQ.refetch()}
            />
          )}

          {candidatesQ.data && candidatesQ.data.length === 0 && (
            <EmptyState
              icon="⊘"
              title="Nada compatible en este paso"
              description="Con lo que elegiste hasta acá no queda ningún candidato de este tipo en stock. Volvé un paso y cambiá alguna pieza, o salteá este componente."
              action={
                <Button variant="primary" onClick={() => goToStep(Math.max(0, step - 1))}>
                  ← Volver un paso
                </Button>
              }
            />
          )}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {(candidatesQ.data ?? []).map((option) => (
              <OptionCard
                key={option.productId}
                option={option}
                actionLabel="elegir"
                selected={picks[step] === option.productId}
                onAction={(picked) => choose(picked.productId)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Resumen final */}
      {done && (
        <section className="space-y-4">
          {context.length === 0 ? (
            <EmptyState
              icon="∅"
              title="No elegiste nada"
              description="Volvé al primer paso y armá tu PC pieza por pieza."
              action={
                <Button variant="primary" onClick={reset}>
                  ↻ Empezar de nuevo
                </Button>
              }
            />
          ) : (
            <Panel padding="none" className="overflow-hidden">
              <div className="px-4 py-3 border-b border-line bg-ink-700/40 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-cyan">
                    // TU_ARMADO
                  </div>
                  <p className="text-sm text-fg-muted mt-0.5">
                    {check?.summary ?? "Revisá el armado antes de comprar."}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={reset}>
                    ↻ empezar de nuevo
                  </Button>
                  <Button
                    variant="magenta"
                    loading={pending}
                    onClick={() => addAll(context)}
                  >
                    ▶ Agregar todo al carrito ({context.length})
                  </Button>
                </div>
              </div>
              <ul>
                {(check?.items ?? []).map((item) => (
                  <BuildItemRow key={item.productId} item={item} />
                ))}
              </ul>
              <div className="px-4 py-3 border-t border-line flex items-center justify-between">
                <span className="font-display uppercase tracking-widest2 text-fg-muted text-sm">
                  Total
                </span>
                <span className="font-display font-black text-2xl text-neon-cyan text-glow-cyan">
                  {formatPrice(check?.total ?? 0)}
                </span>
              </div>
            </Panel>
          )}

          {check && check.missingTypes.length > 0 && (
            <ErrorBanner
              tag="FALTA"
              message={`Para que la PC arranque todavía te falta: ${check.missingTypes
                .map((type) => componentTypeLabel(type))
                .join(" · ")}.`}
            />
          )}
        </section>
      )}
    </div>
  );
}

/* ================================================================== *
 * Pantalla
 * ================================================================== */

/**
 * `/build` — armador guiado (docs §5).
 *
 * Todo el estado vive en la URL (`?mode=&budget=&useCase=&picks=&step=`), así
 * que F5, el botón "atrás" y compartir el link conservan el armado.
 */
export function BuildPage() {
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.get("mode") === "pasos" ? "pasos" : "presupuesto";

  /** Escribe claves en la URL sin ensuciarla con valores vacíos. */
  function setParam(next: Record<string, string | undefined>) {
    setParams((prev) => {
      const updated = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(next)) {
        if (value) updated.set(key, value);
        else updated.delete(key);
      }
      return updated;
    });
  }

  function switchMode(nextMode: Mode) {
    if (nextMode === mode) return;
    setParam({ mode: nextMode === "presupuesto" ? undefined : nextMode });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="// ARMADOR_DE_PC"
        title="Armá tu PC"
        subtitle="Decinos el presupuesto y te la armamos, o elegí pieza por pieza: en cada paso solo aparece lo que es compatible con lo que ya elegiste."
        accent="magenta"
      />

      <div className="flex items-center gap-1 border-b border-line">
        <button
          type="button"
          className={`tab ${mode === "presupuesto" ? "tab-active" : ""}`}
          onClick={() => switchMode("presupuesto")}
          aria-pressed={mode === "presupuesto"}
        >
          Por presupuesto
        </button>
        <button
          type="button"
          className={`tab ${mode === "pasos" ? "tab-active" : ""}`}
          onClick={() => switchMode("pasos")}
          aria-pressed={mode === "pasos"}
        >
          Paso a paso
        </button>
      </div>

      {mode === "presupuesto" ? (
        <BudgetMode params={params} setParam={setParam} />
      ) : (
        <StepMode params={params} setParam={setParam} />
      )}
    </div>
  );
}
