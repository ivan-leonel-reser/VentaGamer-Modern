import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  changeUserRole,
  createRole,
  deleteRole,
  getPermissions,
  getRoles,
  getUsers,
  setUserBlocked,
  updateRole,
  type Role,
} from "../features/admin/admin.api";
import { useAuthStore } from "../features/auth/auth.store";
import { fieldError, toApiError } from "../lib/errors";
import { formatDate } from "../lib/format";
import { LANGUAGE_NAMES, normalizeLanguage } from "../lib/i18n";
import { queryKeys } from "../lib/queryKeys";
import { useDebouncedValue } from "../lib/useDebouncedValue";
import { Button } from "../components/ui/Button";
import { Chip } from "../components/ui/Chip";
import { useConfirm } from "../components/ui/confirmContext";
import { EmptyState } from "../components/ui/EmptyState";
import { Field } from "../components/ui/Field";
import { Modal } from "../components/ui/Modal";
import { PageHeader } from "../components/ui/PageHeader";
import { Pagination } from "../components/ui/Pagination";
import { Panel } from "../components/ui/Panel";
import { Spinner } from "../components/ui/Spinner";
import { TabList } from "../components/ui/Tabs";
import { tabPanelProps } from "../components/ui/tabIds";
import { useToast } from "../components/ui/toastContext";

type Tab = "roles" | "users";
const USERS_PAGE_SIZE = 10;
const TABS_ID = "admin-tabs";

export function AdminPage() {
  const { t } = useTranslation();
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canReadRoles = hasPermission("roles.read");
  const canRegisterUsers = hasPermission("users.register");

  // B8: un rol con `users.register` pero sin `roles.read` entraba al tab Roles
  // y recibia un 403. Arrancamos en el tab que si puede ver.
  const [selected, setSelected] = useState<Tab>(canReadRoles ? "roles" : "users");
  const tab: Tab = selected === "roles" && !canReadRoles ? "users" : selected;

  const tabs = [
    ...(canReadRoles ? [{ id: "roles" as const, label: t("admin.tabs.roles") }] : []),
    ...(canRegisterUsers ? [{ id: "users" as const, label: t("admin.tabs.users") }] : []),
  ];

  // El guard de acceso vive en <RequirePermission> (router): aca NO puede
  // haber un early-return antes de los hooks (bug M3).
  return (
    <div className="space-y-6">
      <PageHeader eyebrow={t("admin.eyebrow")} title={t("admin.title")} subtitle={t("admin.subtitle")} />

      {tabs.length > 1 && (
        <TabList idPrefix={TABS_ID} label={t("admin.tabs.label")} tabs={tabs} value={tab} onChange={setSelected} />
      )}

      <div {...(tabs.length > 1 ? tabPanelProps(TABS_ID, tab) : {})}>
        {tab === "roles" && canReadRoles && <RolesTab />}
        {tab === "users" && canRegisterUsers && <UsersTab />}
      </div>
    </div>
  );
}

function LoadError({ onRetry, description }: { onRetry: () => void; description: string }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon="⚠"
      headingLevel={2}
      title={t("admin.loadErrorTitle")}
      description={description}
      action={
        <Button variant="primary" onClick={onRetry}>
          <span aria-hidden>↻</span> {t("common.retry")}
        </Button>
      }
    />
  );
}

function RolesTab() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const rolesQ = useQuery({ queryKey: queryKeys.admin.roles(), queryFn: getRoles });
  const permsQ = useQuery({ queryKey: queryKeys.admin.permissions(), queryFn: getPermissions });
  const canWrite = useAuthStore((s) => s.hasPermission("roles.write"));

  const [editing, setEditing] = useState<Role | null>(null);
  const [creating, setCreating] = useState(false);

  const delMut = useMutation({
    mutationFn: (role: Role) => deleteRole(role.id),
    onSuccess: (_data, role) => {
      void qc.invalidateQueries({ queryKey: queryKeys.admin.roles() });
      // Los usuarios con ese rol cambian de permisos efectivos.
      void qc.invalidateQueries({ queryKey: queryKeys.admin.users() });
      toast.success(t("admin.roles.toast.deleted", { name: role.name }));
    },
    onError: (err, role) =>
      toast.error(toApiError(err).message, { title: t("admin.roles.toast.deleteFailed", { name: role.name }) }),
  });

  async function askDelete(role: Role) {
    if (delMut.isPending) return;
    const ok = await confirm({
      title: t("admin.roles.delete.title"),
      resource: role.name,
      message: t("admin.roles.delete.message"),
      confirmLabel: t("admin.roles.delete.confirm"),
      variant: "danger",
    });
    if (ok) delMut.mutate(role);
  }

  if (rolesQ.isLoading || permsQ.isLoading)
    return (
      <div className="py-12 flex justify-center">
        <Spinner label={t("admin.roles.loading")} />
      </div>
    );
  if (!rolesQ.data || !permsQ.data)
    return (
      <LoadError
        description={t("admin.roles.loadError")}
        onRetry={() => {
          void rolesQ.refetch();
          void permsQ.refetch();
        }}
      />
    );

  const roles = rolesQ.data;
  const permissions = permsQ.data;

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center gap-3 flex-wrap">
        <p className="font-mono text-xs text-fg-muted">{t("admin.roles.count", { count: roles.length })}</p>
        {canWrite && (
          <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
            + {t("admin.roles.new")}
          </Button>
        )}
      </div>

      <ul className="grid md:grid-cols-2 gap-3">
        {roles.map((role) => {
          const deleting = delMut.isPending && delMut.variables?.id === role.id;
          const parents = role.parentRoleIds
            .map((pid) => roles.find((r) => r.id === pid)?.name)
            .filter((n): n is string => !!n);
          return (
            <li key={role.id}>
              <Panel corners padding="md" className="space-y-3 h-full" aria-busy={deleting || undefined}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-display font-bold text-lg">{role.name}</h2>
                    {role.description && <p className="text-fg-muted text-sm">{role.description}</p>}
                  </div>
                  {canWrite && (
                    <div className="flex flex-col gap-1 text-right">
                      <button
                        type="button"
                        onClick={() => setEditing(role)}
                        disabled={deleting}
                        aria-label={t("admin.roles.editAria", { name: role.name })}
                        className="min-h-[24px] font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-cyan hover:text-glow-cyan disabled:opacity-40"
                      >
                        [{t("common.edit")}]
                      </button>
                      <button
                        type="button"
                        onClick={() => void askDelete(role)}
                        disabled={delMut.isPending}
                        aria-busy={deleting || undefined}
                        aria-label={t("admin.roles.deleteAria", { name: role.name })}
                        className="min-h-[24px] font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-red hover:text-glow-magenta disabled:opacity-40"
                      >
                        [{deleting ? "…" : t("common.delete")}]
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="sr-only">{t("admin.roles.permissions")}</h3>
                  {role.permissionIds.length === 0 ? (
                    <p className="font-mono text-xs text-fg-muted">{t("admin.roles.noPermissions")}</p>
                  ) : (
                    <ul className="flex flex-wrap gap-1">
                      {role.permissionIds.map((pid) => {
                        const p = permissions.find((x) => x.id === pid);
                        return p ? (
                          <li key={pid}>
                            <Chip tone="cyan" title={p.description}>
                              {p.code}
                            </Chip>
                          </li>
                        ) : null;
                      })}
                    </ul>
                  )}
                </div>

                {parents.length > 0 && (
                  <p className="font-mono text-xs text-fg-muted border-t border-line pt-2">
                    <span className="text-neon-magenta">
                      <span aria-hidden>↳ </span>
                      {t("admin.roles.inherits")}
                    </span>{" "}
                    {parents.join(" · ")}
                  </p>
                )}
              </Panel>
            </li>
          );
        })}
      </ul>

      {(creating || editing) && (
        <RoleEditor
          role={editing}
          allRoles={roles}
          allPermissions={permissions}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={(name, wasEdit) => {
            setCreating(false);
            setEditing(null);
            void qc.invalidateQueries({ queryKey: queryKeys.admin.roles() });
            void qc.invalidateQueries({ queryKey: queryKeys.admin.users() });
            toast.success(t(wasEdit ? "admin.roles.toast.updated" : "admin.roles.toast.created", { name }));
          }}
        />
      )}
    </div>
  );
}

function toggle(set: Set<number>, id: number): Set<number> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

function RoleEditor({
  role,
  allRoles,
  allPermissions,
  onClose,
  onSaved,
}: {
  role: Role | null;
  allRoles: Role[];
  allPermissions: { id: number; code: string; description: string }[];
  onClose: () => void;
  onSaved: (name: string, wasEdit: boolean) => void;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const isEdit = !!role;
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [permIds, setPermIds] = useState<Set<number>>(() => new Set(role?.permissionIds ?? []));
  const [parentIds, setParentIds] = useState<Set<number>>(() => new Set(role?.parentRoleIds ?? []));
  const [localError, setLocalError] = useState<string | null>(null);

  const saveMut = useMutation({
    mutationFn: async () => {
      if (role) {
        await updateRole(role.id, { description, permissionIds: [...permIds], parentRoleIds: [...parentIds] });
        return role.name;
      }
      const created = await createRole({
        name: name.trim(),
        description,
        permissionIds: [...permIds],
        parentRoleIds: [...parentIds],
      });
      return created.name;
    },
    onSuccess: (savedName) => onSaved(savedName, isEdit),
  });

  const serverError = saveMut.error ? toApiError(saveMut.error) : null;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (saveMut.isPending) return;
    setLocalError(null);
    saveMut.reset();
    if (!isEdit && !name.trim()) return setLocalError(t("admin.roles.validation.name"));
    saveMut.mutate();
  }

  return (
    <Modal
      open
      title={isEdit ? t("admin.roles.editTitle", { name: role?.name }) : t("admin.roles.createTitle")}
      onClose={onClose}
      size="lg"
      error={localError ?? saveMut.error ?? undefined}
      onDismissError={() => {
        setLocalError(null);
        saveMut.reset();
      }}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saveMut.isPending}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" type="submit" form={formId} loading={saveMut.isPending}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={onSubmit} className="space-y-4" noValidate>
        {!isEdit && (
          <Field label={t("admin.roles.fields.name")} required error={fieldError(serverError, "name")}>
            <input value={name} onChange={(e) => setName(e.target.value)} className="input" required />
          </Field>
        )}
        <Field label={t("admin.roles.fields.description")} error={fieldError(serverError, "description")}>
          <input value={description} onChange={(e) => setDescription(e.target.value)} className="input" />
        </Field>

        <fieldset>
          <legend className="label">
            {t("admin.roles.fields.permissions", { selected: permIds.size, total: allPermissions.length })}
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-72 overflow-y-auto border border-line p-2 bg-ink-900/40">
            {allPermissions.map((p) => {
              const checked = permIds.has(p.id);
              return (
                <label
                  key={p.id}
                  className={`flex items-center gap-2 px-2 py-1.5 min-h-[32px] cursor-pointer text-sm transition-colors ${
                    checked ? "bg-neon-cyan/10 text-neon-cyan" : "hover:bg-ink-700"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => setPermIds((s) => toggle(s, p.id))}
                    className="accent-neon-cyan w-4 h-4"
                  />
                  <span className="font-mono text-xs">{p.code}</span>
                  {p.description && <span className="sr-only"> — {p.description}</span>}
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="label">{t("admin.roles.fields.parents")}</legend>
          <p className="text-fg-muted text-xs mb-2">{t("admin.roles.parentsHint")}</p>
          <div className="flex flex-wrap gap-2">
            {allRoles
              .filter((r) => r.id !== role?.id)
              .map((r) => {
                const checked = parentIds.has(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setParentIds((s) => toggle(s, r.id))}
                    aria-pressed={checked}
                    className={`min-h-[32px] px-2 py-1 border font-mono text-xs uppercase tracking-widest2 transition-colors ${
                      checked
                        ? "border-neon-magenta text-neon-magenta bg-neon-magenta/5"
                        : "border-line text-fg-muted hover:border-neon-magenta/40"
                    }`}
                  >
                    <span aria-hidden>{checked ? "↳ " : "+ "}</span>
                    {r.name}
                  </button>
                );
              })}
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}

function UsersTab() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const currentUserId = useAuthStore((s) => s.user?.id ?? null);
  const [searchInput, setSearchInput] = useState("");
  const search = useDebouncedValue(searchInput.trim(), 350);
  // Pagina atada a la busqueda: al cambiarla vuelve sola a 1 (sin efecto).
  const [pageState, setPageState] = useState({ key: search, page: 1 });
  const page = pageState.key === search ? pageState.page : 1;
  const usersQ = useQuery({
    queryKey: queryKeys.admin.users({ search, page, pageSize: USERS_PAGE_SIZE }),
    queryFn: () => getUsers({ search, page, pageSize: USERS_PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const rolesQ = useQuery({ queryKey: queryKeys.admin.roles(), queryFn: getRoles });

  /**
   * Bloquear/desbloquear y cambiar rol requieren `roles.write` en el
   * backend: sin el permiso los controles quedan en solo lectura.
   */
  const canManage = useAuthStore((s) => s.hasPermission("roles.write"));

  const blockMut = useMutation({
    mutationFn: ({ id, blocked }: { id: number; blocked: boolean; username: string }) => setUserBlocked(id, blocked),
    onSuccess: (_data, v) => {
      void qc.invalidateQueries({ queryKey: queryKeys.admin.users() });
      toast.success(t(v.blocked ? "admin.users.toast.blocked" : "admin.users.toast.unblocked", { username: v.username }));
    },
    onError: (err) => toast.error(toApiError(err).message, { title: t("admin.users.toast.failed") }),
  });

  const roleMut = useMutation({
    mutationFn: ({ userId, roleId }: { userId: number; roleId: number; username: string }) =>
      changeUserRole(userId, roleId),
    onSuccess: (_data, v) => {
      void qc.invalidateQueries({ queryKey: queryKeys.admin.users() });
      const roleName = rolesQ.data?.find((r) => r.id === v.roleId)?.name ?? "";
      toast.success(t("admin.users.toast.roleChanged", { username: v.username, role: roleName }));
    },
    onError: (err) => {
      // El refetch devuelve el <select> al valor real del server.
      void qc.invalidateQueries({ queryKey: queryKeys.admin.users() });
      toast.error(toApiError(err).message, { title: t("admin.users.toast.failed") });
    },
  });

  const searchForm = (
    <form role="search" className="flex flex-wrap items-end gap-3" onSubmit={(e) => e.preventDefault()}>
      <Field
        label={t("admin.users.searchLabel")}
        hint={t("admin.users.searchHint")}
        className="flex-1 min-w-[min(260px,100%)]"
      >
        <input
          type="search"
          placeholder={t("admin.users.searchPlaceholder")}
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          className="input font-mono"
          autoComplete="off"
          spellCheck={false}
        />
      </Field>
      {searchInput && (
        <Button variant="ghost" type="button" onClick={() => setSearchInput("")}>
          {t("common.clear")}
        </Button>
      )}
    </form>
  );

  if (usersQ.isLoading || rolesQ.isLoading)
    return (
      <div className="space-y-4">
        {searchForm}
        <div className="py-12 flex justify-center">
          <Spinner label={t("admin.users.loading")} />
        </div>
      </div>
    );
  if (!usersQ.data || !rolesQ.data)
    return (
      <div className="space-y-4">
        {searchForm}
        <LoadError
          description={t("admin.users.loadError")}
          onRetry={() => {
            void usersQ.refetch();
            void rolesQ.refetch();
          }}
        />
      </div>
    );

  const roles = rolesQ.data;
  const result = usersQ.data;
  const refreshing = usersQ.isFetching && usersQ.isPlaceholderData;

  return (
    <div className="space-y-4">
      {searchForm}
      <p role="status" aria-live="polite" aria-atomic="true" className="font-mono text-xs text-fg-muted">
        {search
          ? t("admin.users.resultsFor", { count: result.totalItems, search })
          : t("admin.users.results", { count: result.totalItems })}
        {refreshing && ` · ${t("admin.users.refreshing")}`}
      </p>
      {result.items.length === 0 ? (
        <EmptyState
          icon="⌕"
          headingLevel={2}
          title={t("admin.users.emptyTitle")}
          description={search ? t("admin.users.emptySearch", { search }) : t("admin.users.emptyDescription")}
        />
      ) : (
        <Panel padding="none" className="overflow-hidden">
          {!canManage && (
            <p className="px-4 py-2 border-b border-line text-xs text-fg-muted">{t("admin.users.readOnly")}</p>
          )}
          <div className="overflow-x-auto" aria-busy={refreshing || undefined}>
            <table className="table-cyber">
              <caption className="sr-only">{t("admin.users.caption")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("auth.fields.username")}</th>
                  <th scope="col">{t("admin.users.colRole")}</th>
                  <th scope="col">{t("admin.users.colLanguage")}</th>
                  <th scope="col">{t("admin.users.colCreated")}</th>
                  <th scope="col">{t("admin.users.colStatus")}</th>
                  <th scope="col">
                    <span className="sr-only">{t("adminOrders.colActions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((u) => {
                  const isSelf = u.id === currentUserId;
                  const changingRole = roleMut.isPending && roleMut.variables?.userId === u.id;
                  const blocking = blockMut.isPending && blockMut.variables?.id === u.id;
                  const lang = normalizeLanguage(u.languageCode);
                  return (
                    <tr key={u.id} aria-busy={changingRole || blocking || undefined}>
                      <th scope="row" className="!font-normal text-left font-display font-semibold">
                        {u.username}
                        {isSelf && <span className="ml-2 text-xs text-fg-muted">({t("admin.users.you")})</span>}
                      </th>
                      <td>
                        <select
                          value={roles.find((r) => r.name === u.roleName)?.id ?? ""}
                          // El backend rechaza la auto-modificacion (auto_modificacion).
                          disabled={!canManage || isSelf || roleMut.isPending}
                          aria-label={t("admin.users.roleAria", { username: u.username })}
                          onChange={(e) =>
                            roleMut.mutate({ userId: u.id, roleId: Number(e.target.value), username: u.username })
                          }
                          className="input !py-1 !text-xs min-h-[32px] disabled:opacity-60"
                        >
                          {roles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <Chip tone="muted" lang={lang}>
                          {LANGUAGE_NAMES[lang]}
                        </Chip>
                      </td>
                      <td className="font-mono text-xs text-fg-muted">{formatDate(u.createdAtUtc)}</td>
                      <td>
                        {u.isBlocked ? (
                          <Chip tone="red">{t("admin.users.blocked")}</Chip>
                        ) : (
                          <Chip tone="green">{t("admin.users.active")}</Chip>
                        )}
                      </td>
                      <td className="text-right">
                        {canManage && !isSelf && (
                          <button
                            type="button"
                            disabled={blockMut.isPending}
                            aria-busy={blocking || undefined}
                            onClick={() => blockMut.mutate({ id: u.id, blocked: !u.isBlocked, username: u.username })}
                            aria-label={t(u.isBlocked ? "admin.users.unblockAria" : "admin.users.blockAria", {
                              username: u.username,
                            })}
                            className={`min-h-[24px] py-1 font-mono text-[0.7rem] uppercase tracking-widest2 disabled:opacity-40 ${
                              u.isBlocked ? "text-neon-green hover:text-glow-cyan" : "text-neon-red hover:text-glow-magenta"
                            }`}
                          >
                            [{blocking ? "…" : t(u.isBlocked ? "admin.users.unblock" : "admin.users.block")}]
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      <Pagination
        page={result.page}
        totalPages={result.totalPages}
        disabled={usersQ.isFetching}
        label={t("admin.users.paginationLabel")}
        onPageChange={(next) => setPageState({ key: search, page: next })}
      />
    </div>
  );
}
