import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorBanner } from "../components/ui/ErrorBanner";
import { PageHeader } from "../components/ui/PageHeader";
import { Panel } from "../components/ui/Panel";
import { Spinner } from "../components/ui/Spinner";
import { useConfirm } from "../components/ui/confirmContext";
import { useToast } from "../components/ui/toastContext";
import { deleteBuild, getBuilds } from "../features/builds/builds.api";
import { toErrorMessage } from "../lib/errors";
import { formatDateTime, formatPrice } from "../lib/format";
import { queryKeys } from "../lib/queryKeys";

/** `/builds` — armados guardados del usuario. */
export function SavedBuildsPage() {
  const { t } = useTranslation();
  const toast = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: queryKeys.builds.list(), queryFn: getBuilds });
  const builds = q.data ?? [];

  const remove = useMutation({
    mutationFn: (build: { id: number; name: string }) => deleteBuild(build.id),
    onSuccess: (_data, build) => {
      toast.success(t("builds.deleted", { name: build.name }), { title: t("builds.toastTitle") });
      void queryClient.invalidateQueries({ queryKey: queryKeys.builds.all() });
    },
    onError: (err) => toast.error(toErrorMessage(err), { title: t("builds.toastTitle") }),
  });

  async function onDelete(build: { id: number; name: string }) {
    const ok = await confirm({
      title: t("builds.deleteTitle"),
      message: t("builds.deleteMessage"),
      resource: build.name,
      confirmLabel: t("common.delete"),
      variant: "danger",
    });
    if (ok) remove.mutate(build);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("builds.eyebrow")}
        title={t("builds.title")}
        subtitle={builds.length > 0 ? t("builds.subtitle", { count: builds.length }) : t("builds.subtitleEmpty")}
        accent="magenta"
        actions={
          <Link to="/build" className="btn btn-primary">
            <span aria-hidden>+</span> {t("builds.new")}
          </Link>
        }
      />

      {q.isLoading && (
        <div className="py-16 flex justify-center">
          <Spinner label={t("builds.loading")} />
        </div>
      )}
      {q.isError && <ErrorBanner tag={t("builds.tag")} error={q.error} onRetry={() => void q.refetch()} />}

      {q.isSuccess && builds.length === 0 && (
        <EmptyState
          icon="⧉"
          headingLevel={2}
          title={t("builds.emptyTitle")}
          description={t("builds.emptyDescription")}
          action={
            <Link to="/build" className="btn btn-primary">
              <span aria-hidden>▶</span> {t("builds.new")}
            </Link>
          }
        />
      )}

      {builds.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label={t("builds.listLabel")}>
          {builds.map((build) => (
            <li key={build.id}>
              <Panel corners padding="md" className="h-full flex flex-col gap-3">
                <div className="min-w-0">
                  <div aria-hidden className="font-mono text-[0.65rem] uppercase tracking-widest2 text-neon-magenta">
                    #{String(build.id).padStart(4, "0")}
                  </div>
                  <h2 className="font-display font-bold text-lg break-words">
                    <Link to={`/builds/${build.id}`} className="hover:text-neon-cyan transition-colors">
                      {build.name}
                    </Link>
                  </h2>
                  <p className="text-xs text-fg-muted font-mono mt-0.5">
                    {t("builds.updatedAt", { date: formatDateTime(build.updatedAtUtc) })}
                  </p>
                </div>
                <dl className="grid grid-cols-2 gap-2 font-mono text-xs">
                  <div>
                    <dt className="text-fg-muted uppercase tracking-widest2">{t("builds.units")}</dt>
                    <dd className="text-fg text-base">{build.units}</dd>
                  </div>
                  <div className="text-right">
                    <dt className="text-fg-muted uppercase tracking-widest2">{t("builds.total")}</dt>
                    <dd className="text-neon-cyan font-display font-bold text-base">{formatPrice(build.total)}</dd>
                  </div>
                </dl>
                <div className="mt-auto flex flex-wrap gap-2">
                  <Link
                    to={`/builds/${build.id}`}
                    className="btn btn-primary btn-sm"
                    aria-label={t("builds.open", { name: build.name })}
                  >
                    {t("builds.openShort")} <span aria-hidden>→</span>
                  </Link>
                  <Button
                    size="sm"
                    variant="danger"
                    loading={remove.isPending && remove.variables?.id === build.id}
                    aria-label={t("builds.delete", { name: build.name })}
                    onClick={() => void onDelete(build)}
                  >
                    {t("common.delete")}
                  </Button>
                </div>
              </Panel>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
