import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button } from "../../components/ui/Button";
import { Field } from "../../components/ui/Field";
import { Modal } from "../../components/ui/Modal";
import { useToast } from "../../components/ui/toastContext";
import { queryKeys } from "../../lib/queryKeys";
import { useAuthStore } from "../auth/auth.store";
import { BUILD_NAME_MAX, cleanBuildName, createBuild, normalizeBuildItems } from "./builds.api";
import type { BuildItemInput, SavedBuild } from "./builds.api";

type Props = {
  items: BuildItemInput[];
  /** Nombre sugerido ("Gaming 1080p · US$ 1.200"). */
  defaultName?: string;
  size?: "sm" | "md";
};

/**
 * "Guardar armado": pide un nombre en un diálogo y hace `POST /api/builds`.
 * Solo se muestra con `wishlist.use` (el mismo permiso que la lista de deseos).
 */
export function SaveBuildButton({ items, defaultName = "", size = "md" }: Props) {
  const { t } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(defaultName);
  const [saved, setSaved] = useState<SavedBuild | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const mutation = useMutation({
    mutationFn: () => createBuild({ name: cleanBuildName(name), items: normalizeBuildItems(items) }),
    onSuccess: (build) => {
      setSaved(build);
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.builds.all() });
      toast.success(t("builds.save.done", { name: build.name }), { title: t("builds.toastTitle") });
    },
  });

  if (!user || !hasPermission("wishlist.use")) return null;
  const valid = cleanBuildName(name).length > 0 && normalizeBuildItems(items).length > 0;

  return (
    <>
      <Button
        variant="ghost"
        size={size}
        disabled={items.length === 0}
        onClick={() => {
          setName(defaultName);
          mutation.reset();
          setOpen(true);
        }}
      >
        <span aria-hidden>⧉</span> {t("builds.save.button")}
      </Button>
      {saved && (
        <Link to={`/builds/${saved.id}`} className="btn btn-ghost btn-sm" aria-live="polite">
          {t("builds.save.view")} <span aria-hidden>→</span>
        </Link>
      )}

      <Modal
        open={open}
        title={t("builds.save.title")}
        onClose={() => setOpen(false)}
        initialFocusRef={inputRef}
        error={mutation.error ?? undefined}
        onDismissError={() => mutation.reset()}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              type="submit"
              form="save-build-form"
              disabled={!valid}
              loading={mutation.isPending}
              loadingLabel={t("builds.save.saving")}
            >
              {t("builds.save.confirm")}
            </Button>
          </>
        }
      >
        <form
          id="save-build-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) mutation.mutate();
          }}
          className="space-y-3"
        >
          <p className="text-sm text-fg-muted">{t("builds.save.description", { count: normalizeBuildItems(items).length })}</p>
          <Field label={t("builds.fields.name")} required hint={t("builds.fields.nameHint", { max: BUILD_NAME_MAX })}>
            {(control) => (
              <input
                {...control}
                ref={inputRef}
                className="input"
                value={name}
                maxLength={BUILD_NAME_MAX}
                autoComplete="off"
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
        </form>
      </Modal>
    </>
  );
}
