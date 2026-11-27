import { api } from "../../lib/api";
import type {
  BuildRequest,
  BuildResponse,
  CheckResponse,
  CompatibilityOption,
  CompatibilityRule,
  ComponentType,
  NegotiateRequest,
  NegotiateResponse,
  OptimizeRequest,
  OptimizeResponse,
  RecommendationsResponse,
} from "./compatibility.types";

/**
 * U7 — las N mejores builds exactas (branch and bound, en paralelo).
 * Errores: 429 (rate limit) y 503 `optimizador_ocupado`.
 */
export async function optimizeBuild(req: OptimizeRequest): Promise<OptimizeResponse> {
  const { data } = await api.post<OptimizeResponse>("/compatibility/optimize", {
    budget: req.budget,
    useCase: req.useCase,
    ownedProductIds: req.ownedProductIds ?? [],
    top: req.top ?? 3,
    parallel: req.parallel ?? true,
  });
  return data;
}

/**
 * U6 — negociacion FIPA entre agentes (comprador + vendedores por tipo).
 * Un 404 significa que el endpoint todavia no esta desplegado.
 */
export async function negotiateBuild(req: NegotiateRequest): Promise<NegotiateResponse> {
  const { data } = await api.post<NegotiateResponse>("/compatibility/negotiate", {
    budget: req.budget,
    useCase: req.useCase,
    ownedProductIds: req.ownedProductIds ?? [],
    preferredBrand: req.preferredBrand || undefined,
  });
  return data;
}

/** El backend recibe los ids como CSV (`?cart=43,32`, `?context=43,32`). */
function csv(ids: readonly number[] | undefined): string | undefined {
  if (!ids || ids.length === 0) return undefined;
  return ids.join(",");
}

export type RecommendationsParams = {
  /** Producto "foco": el último componente de PC que el usuario agregó. */
  productId: number;
  /** Todo lo que hay en el carrito: de acá sale el perfil acumulado (§2.2). */
  cart?: number[];
  budget?: number;
};

/**
 * Sugerencias para completar el armado.
 *
 * `productId` es obligatorio (sin él el backend responde 400 `invalido`);
 * `cart` es lo que hace que las restricciones se acumulen.
 */
export async function getRecommendations(
  params: RecommendationsParams
): Promise<RecommendationsResponse> {
  const { data } = await api.get<RecommendationsResponse>(
    "/compatibility/recommendations",
    {
      params: {
        productId: params.productId,
        cart: csv(params.cart),
        budget: params.budget,
      },
    }
  );
  return data;
}

/** Veredicto completo de una lista de productos (reglas + faltantes + watts). */
export async function checkBuild(productIds: number[]): Promise<CheckResponse> {
  const { data } = await api.post<CheckResponse>("/compatibility/check", {
    productIds,
  });
  return data;
}

export type CandidatesParams = {
  type: ComponentType;
  /** Lo ya elegido. Sin contexto devuelve el catálogo del tipo, sin filtrar. */
  context?: number[];
  maxPrice?: number;
  take?: number;
};

/** Candidatos de un tipo que pasan TODAS las reglas contra `context`. */
export async function getCandidates(
  params: CandidatesParams
): Promise<CompatibilityOption[]> {
  const { data } = await api.get<CompatibilityOption[]>(
    "/compatibility/candidates",
    {
      params: {
        type: params.type,
        context: csv(params.context),
        maxPrice: params.maxPrice,
        take: params.take,
      },
    }
  );
  return data;
}

/** Build completa por presupuesto + caso de uso (el motor del chatbot). */
export async function buildPc(req: BuildRequest): Promise<BuildResponse> {
  const { data } = await api.post<BuildResponse>("/compatibility/build", req);
  return data;
}

/** Catálogo de reglas del motor (R1..R16), para la ayuda de la UI. */
export async function getRules(): Promise<CompatibilityRule[]> {
  const { data } = await api.get<CompatibilityRule[]>("/compatibility/rules");
  return data;
}

/** `["gaming1080", "gaming1440", …]` — las etiquetas las pone el front. */
export async function getUseCases(): Promise<string[]> {
  const { data } = await api.get<string[]>("/compatibility/use-cases");
  return data;
}

/**
 * Compatibles con UN producto puntual (lo que usa el detalle de producto).
 *
 * `type` es OBLIGATORIO: sin él el backend responde 400. Por eso el detalle
 * dispara una consulta por cada tipo relacionado.
 */
export async function getCompatibleWith(
  productId: number,
  type: ComponentType,
  options: { maxPrice?: number; take?: number } = {}
): Promise<CompatibilityOption[]> {
  const { data } = await api.get<CompatibilityOption[]>(
    `/products/compatible-with/${productId}`,
    { params: { type, maxPrice: options.maxPrice, take: options.take } }
  );
  return data;
}
