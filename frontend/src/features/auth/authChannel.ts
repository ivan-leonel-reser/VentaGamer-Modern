import type { Session } from "./auth.types";

/**
 * Sincroniza la sesion entre pestanas del mismo origen.
 *
 * El access token vive solo en memoria, asi que cada pestana tiene el suyo.
 * Cuando una pestana renueva (o cierra) la sesion avisa al resto: sin esto,
 * dos pestanas renovando a la vez con la misma cookie rotada se pisaban.
 */
export type AuthMessage = { type: "session"; session: Session } | { type: "logout" };

const CHANNEL_NAME = "ventagamer-auth";

let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (channel) return channel;
  if (typeof BroadcastChannel === "undefined") return null;
  channel = new BroadcastChannel(CHANNEL_NAME);
  return channel;
}

export function broadcastSession(session: Session): void {
  getChannel()?.postMessage({ type: "session", session } satisfies AuthMessage);
}

export function broadcastLogout(): void {
  getChannel()?.postMessage({ type: "logout" } satisfies AuthMessage);
}

/** Escucha los avisos de las otras pestanas. Devuelve la funcion para desuscribirse. */
export function onAuthMessage(listener: (message: AuthMessage) => void): () => void {
  const ch = getChannel();
  if (!ch) return () => undefined;
  const handler = (event: MessageEvent<AuthMessage>) => {
    const data = event.data;
    if (data && (data.type === "session" || data.type === "logout")) listener(data);
  };
  ch.addEventListener("message", handler);
  return () => ch.removeEventListener("message", handler);
}
