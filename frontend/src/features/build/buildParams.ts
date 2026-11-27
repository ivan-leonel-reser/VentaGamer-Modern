import { BUILD_STEP_ORDER } from "../compatibility/componentTypes";

/** Escribe claves en la URL del armador (`undefined` borra la clave). */
export type SetBuildParam = (next: Record<string, string | undefined>) => void;

export type BuildModeProps = {
  params: URLSearchParams;
  setParam: SetBuildParam;
};

export const DEFAULT_USE_CASE = "gaming1080";

/** `picks` es posicional: el indice es el paso, `0` = salteado. */
export function parsePicks(raw: string | null): number[] {
  const values = (raw ?? "").split(",").map((value) => Number(value) || 0);
  return BUILD_STEP_ORDER.map((_, index) => values[index] ?? 0);
}

export function serializePicks(picks: number[]): string | undefined {
  const trimmed = [...picks];
  while (trimmed.length > 0 && trimmed[trimmed.length - 1] === 0) trimmed.pop();
  return trimmed.length > 0 ? trimmed.join(",") : undefined;
}
