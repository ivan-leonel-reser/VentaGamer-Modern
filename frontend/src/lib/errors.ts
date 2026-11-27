import axios from "axios";
import i18n from "./i18n";

/**
 * Errores de la API.
 *
 * El backend responde ProblemDetails (RFC 9457, `application/problem+json`):
 * `{ type, title, status, detail, instance, error, traceId, errors? }`, donde
 * `error` es el codigo de maquina (`stock_insuficiente`, `username_existe`...)
 * y `errors` el diccionario de validacion por campo. Se sigue tolerando el
 * formato viejo `{ error, message }`.
 *
 * Regla de mensajes: si el codigo es conocido se muestra el texto traducido
 * (`errors.codes.<codigo>`); si no, el `detail` del servidor para 4xx, y un
 * generico por status para el resto (nunca el detalle crudo de un 500).
 */

export type ApiError = {
  /** HTTP status; `0` si no hubo respuesta (red caida, CORS, timeout). */
  status: number;
  /** Codigo de maquina (`error` de ProblemDetails), si vino. */
  code: string | null;
  /** Texto listo para mostrar, ya traducido. */
  message: string;
  /** `detail ?? message ?? title` del servidor, sin traducir. */
  serverMessage: string | null;
  /** Errores de validacion por campo (`errors` de ProblemDetails). */
  fieldErrors: Record<string, string[]>;
  traceId: string | null;
  /** Cuerpo crudo (para extensiones como `products`). */
  data: Record<string, unknown>;
};

const GENERIC_CODES = new Set(["invalido", "datos_invalidos", "validacion"]);

type RawBody = {
  error?: unknown;
  message?: unknown;
  detail?: unknown;
  title?: unknown;
  traceId?: unknown;
  errors?: unknown;
};

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asFieldErrors(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string[]> = {};
  for (const [field, messages] of Object.entries(value as Record<string, unknown>)) {
    const list = Array.isArray(messages)
      ? messages.filter((m): m is string => typeof m === "string")
      : typeof messages === "string"
        ? [messages]
        : [];
    if (list.length > 0) out[field] = list;
  }
  return out;
}

function statusMessage(status: number): string {
  if (status === 0) {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    return i18n.t(offline ? "errors.offline" : "errors.network");
  }
  if (status === 400) return i18n.t("errors.status.400");
  if (status === 401) return i18n.t("errors.status.401");
  if (status === 403) return i18n.t("errors.status.403");
  if (status === 404) return i18n.t("errors.status.404");
  if (status === 409) return i18n.t("errors.status.409");
  if (status === 413) return i18n.t("errors.status.413");
  if (status === 423) return i18n.t("errors.status.423");
  if (status === 429) return i18n.t("errors.status.429");
  if (status >= 500) return i18n.t("errors.status.500");
  return i18n.t("errors.unknown");
}

/** Texto traducido para un codigo de maquina, o `null` si no lo conocemos. */
export function messageForCode(code: string | null | undefined): string | null {
  if (!code) return null;
  const key = `errors.codes.${code}`;
  return i18n.exists(key) ? i18n.t(key) : null;
}

/** Normaliza cualquier error (axios / Error / unknown) a `ApiError`. */
export function toApiError(err: unknown): ApiError {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status ?? 0;
    const raw = err.response?.data;
    const body: RawBody =
      raw && typeof raw === "object" && !(raw instanceof Blob) ? (raw as RawBody) : {};
    const code = asString(body.error);
    const serverMessage = asString(body.detail) ?? asString(body.message) ?? asString(body.title);
    const fieldErrors = asFieldErrors(body.errors);

    // Codigos genericos ("invalido"): el detail del servidor dice QUE estaba mal.
    const preferDetail = !!code && GENERIC_CODES.has(code) && !!serverMessage && status < 500;
    let message = preferDetail ? serverMessage : messageForCode(code);
    if (!message && Object.keys(fieldErrors).length > 0) message = i18n.t("errors.validation");
    if (!message && status >= 400 && status < 500 && serverMessage) message = serverMessage;
    if (!message) message = statusMessage(status);

    return {
      status,
      code,
      message,
      serverMessage,
      fieldErrors,
      traceId: asString(body.traceId),
      data: body as Record<string, unknown>,
    };
  }

  return {
    status: 0,
    code: null,
    message: err instanceof Error && err.message ? err.message : i18n.t("errors.unknown"),
    serverMessage: null,
    fieldErrors: {},
    traceId: null,
    data: {},
  };
}

/** Mensaje listo para mostrar (usar en `onError` de mutaciones). */
export function toErrorMessage(err: unknown): string {
  return toApiError(err).message;
}

/** Primer error de validacion de un campo (los nombres vienen en camelCase o PascalCase). */
export function fieldError(error: ApiError | null | undefined, field: string): string | undefined {
  if (!error) return undefined;
  const lower = field.toLowerCase();
  for (const [name, messages] of Object.entries(error.fieldErrors)) {
    if (name.toLowerCase() === lower || name.toLowerCase().endsWith(`.${lower}`)) {
      return messages[0];
    }
  }
  return undefined;
}

/** Lista de strings de una extension de ProblemDetails (ej. `products`). */
export function extensionList(error: ApiError, name: string): string[] {
  const value = error.data[name];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}
