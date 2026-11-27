import { api } from "../../lib/api";

export type Role = {
  id: number;
  name: string;
  description: string;
  permissionIds: number[];
  parentRoleIds: number[];
};

export type Permission = {
  id: number;
  code: string;
  description: string;
};

export type AdminUser = {
  id: number;
  username: string;
  roleName: string;
  isBlocked: boolean;
  languageCode: string;
  createdAtUtc: string;
};

export type UserListParams = { search?: string; page?: number; pageSize?: number };

export type UserPage = {
  items: AdminUser[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  /** Relaciones del header `Link` (RFC 8288): `first`, `prev`, `next`, `last`. */
  links: Record<string, string>;
};

/**
 * `Link: </api/admin/users?page=1&pageSize=2>; rel="first", <...>; rel="next"`
 * ⇒ `{ first: "/api/admin/users?page=1&pageSize=2", next: "..." }`.
 * Tolera comillas opcionales y varios `rel` separados por espacio.
 */
export function parseLinkHeader(header: unknown): Record<string, string> {
  const raw = Array.isArray(header) ? header.join(",") : typeof header === "string" ? header : "";
  const out: Record<string, string> = {};
  for (const match of raw.matchAll(/<([^>]*)>\s*((?:;\s*[^;,]+)*)/g)) {
    const rel = /;\s*rel\s*=\s*"?([^";,]+)"?/i.exec(match[2] ?? "")?.[1];
    if (!rel) continue;
    for (const name of rel.trim().split(/\s+/)) out[name.toLowerCase()] = match[1];
  }
  return out;
}

/** `X-Total-Count` numerico, o `null` si falta o no es un numero. */
export function parseTotalCount(header: unknown): number | null {
  const value = Array.isArray(header) ? header[0] : header;
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : null;
}

/** Arma la pagina a partir del cuerpo (array) y los headers `X-Total-Count` + `Link`. */
export function toUserPage(
  items: AdminUser[],
  headers: Record<string, unknown>,
  page: number,
  pageSize: number
): UserPage {
  const links = parseLinkHeader(headers["link"]);
  const total = parseTotalCount(headers["x-total-count"]);
  // Sin total: si el server dice que hay "next", al menos hay una pagina mas.
  const totalItems = total ?? (page - 1) * pageSize + items.length + (links.next ? 1 : 0);
  return {
    items,
    page,
    pageSize,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
    links,
  };
}

export const getRoles = async (): Promise<Role[]> => (await api.get<Role[]>("/admin/roles")).data;
export const getPermissions = async (): Promise<Permission[]> => (await api.get<Permission[]>("/admin/permissions")).data;

/** Usuarios paginados y filtrados por nombre (`?search=&page=&pageSize=`). */
export async function getUsers({ search, page = 1, pageSize = 20 }: UserListParams = {}): Promise<UserPage> {
  const res = await api.get<AdminUser[]>("/admin/users", {
    params: { search: search?.trim() || undefined, page, pageSize },
  });
  return toUserPage(res.data ?? [], res.headers as Record<string, unknown>, page, pageSize);
}

export const createRole = async (req: { name: string; description: string; permissionIds: number[]; parentRoleIds: number[] }) =>
  (await api.post<Role>("/admin/roles", req)).data;

export const updateRole = async (id: number, req: { description: string; permissionIds: number[]; parentRoleIds: number[] }) =>
  (await api.put<Role>(`/admin/roles/${id}`, req)).data;

export const deleteRole = async (id: number) => api.delete(`/admin/roles/${id}`);

export const setUserBlocked = async (id: number, isBlocked: boolean) =>
  api.put(`/admin/users/${id}/blocked`, { isBlocked });

export const changeUserRole = async (userId: number, roleId: number) =>
  api.put(`/admin/users/${userId}/role`, { roleId });
