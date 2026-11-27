import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useRegisterSW } from "virtual:pwa-register/react";

/** Cada cuanto le preguntamos al service worker si hay version nueva. */
const UPDATE_CHECK_MS = 60 * 60 * 1000;

/**
 * Registro del service worker + aviso de version nueva.
 *
 * El SW usa `registerType: "prompt"`: una version nueva queda esperando y
 * NO toma el control sola (cambiar el JS debajo de un checkout a medio
 * hacer es peor que mostrar un cartel). El usuario elige cuando actualizar.
 * Tambien avisa cuando la app quedo lista para usarse sin conexion y
 * cuando se pierde / vuelve la red.
 */
export function PwaUpdatePrompt() {
  const { t } = useTranslation();
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      window.setInterval(() => {
        if (navigator.onLine) void registration.update();
      }, UPDATE_CHECK_MS);
    },
    onRegisterError(error) {
      console.warn("[pwa] no se pudo registrar el service worker", error);
    },
  });

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  useEffect(() => {
    if (!offlineReady) return;
    const timer = window.setTimeout(() => setOfflineReady(false), 6_000);
    return () => window.clearTimeout(timer);
  }, [offlineReady, setOfflineReady]);

  return (
    <>
      {/* Region siempre montada: asi el cambio de estado se anuncia. */}
      <div role="status" aria-live="polite" className="sr-only">
        {online ? "" : t("pwa.offlineBanner")}
      </div>

      {!online && (
        <div className="fixed top-0 inset-x-0 z-[80] bg-neon-yellow text-ink-900 text-center font-mono text-xs uppercase tracking-widest2 py-1.5 px-4">
          <span aria-hidden>⚠ </span>
          {t("pwa.offlineBanner")}
        </div>
      )}

      {(needRefresh || offlineReady) && (
        <div
          role="dialog"
          aria-labelledby="pwa-prompt-title"
          className="fixed bottom-4 left-4 z-[75] panel corners panel-glow max-w-sm px-4 py-3 space-y-2"
        >
          <p id="pwa-prompt-title" className="font-display text-sm uppercase tracking-widest2">
            {needRefresh ? t("pwa.updateTitle") : t("pwa.offlineReadyTitle")}
          </p>
          <p className="text-sm text-fg-muted">
            {needRefresh ? t("pwa.updateDescription") : t("pwa.offlineReadyDescription")}
          </p>
          <div className="flex gap-2 justify-end">
            {needRefresh && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void updateServiceWorker(true)}
              >
                {t("pwa.updateNow")}
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setNeedRefresh(false);
                setOfflineReady(false);
              }}
            >
              {needRefresh ? t("pwa.later") : t("common.close")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
