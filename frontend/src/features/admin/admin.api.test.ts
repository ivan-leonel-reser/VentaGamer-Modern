import { describe, expect, it } from "vitest";
import { parseLinkHeader, parseTotalCount, toUserPage } from "./admin.api";
import type { AdminUser } from "./admin.api";

const REAL_LINK =
  '</api/admin/users?page=1&pageSize=2>; rel="first", </api/admin/users?page=4&pageSize=2>; rel="last", </api/admin/users?page=2&pageSize=2>; rel="next"';

function user(id: number): AdminUser {
  return { id, username: `u${id}`, roleName: "User", isBlocked: false, languageCode: "es", createdAtUtc: "2026-05-07T15:59:23Z" };
}

describe("parseLinkHeader", () => {
  it("lee el formato real del backend", () => {
    expect(parseLinkHeader(REAL_LINK)).toEqual({
      first: "/api/admin/users?page=1&pageSize=2",
      last: "/api/admin/users?page=4&pageSize=2",
      next: "/api/admin/users?page=2&pageSize=2",
    });
  });

  it("tolera rel sin comillas, varios rel y arrays de headers", () => {
    expect(parseLinkHeader(['<a?page=1>; rel=prev', '<a?page=3>; rel="next last"'])).toEqual({
      prev: "a?page=1",
      next: "a?page=3",
      last: "a?page=3",
    });
  });

  it("sin header o basura ⇒ {}", () => {
    expect(parseLinkHeader(undefined)).toEqual({});
    expect(parseLinkHeader("cualquier cosa")).toEqual({});
  });
});

describe("parseTotalCount", () => {
  it("acepta string, number y array", () => {
    expect(parseTotalCount("8")).toBe(8);
    expect(parseTotalCount(3)).toBe(3);
    expect(parseTotalCount(["12"])).toBe(12);
  });

  it("falta o no es numero ⇒ null", () => {
    expect(parseTotalCount(undefined)).toBeNull();
    expect(parseTotalCount("")).toBeNull();
    expect(parseTotalCount("abc")).toBeNull();
    expect(parseTotalCount("-1")).toBeNull();
  });
});

describe("toUserPage", () => {
  it("calcula totalPages con X-Total-Count", () => {
    const page = toUserPage([user(1), user(3)], { "x-total-count": "8", link: REAL_LINK }, 1, 2);
    expect(page).toMatchObject({ page: 1, pageSize: 2, totalItems: 8, totalPages: 4 });
    expect(page.links.next).toContain("page=2");
  });

  it("sin total: estima con los items y si hay `next`", () => {
    const page = toUserPage([user(1), user(2)], { link: '<x?page=2>; rel="next"' }, 1, 2);
    expect(page.totalItems).toBe(3);
    expect(page.totalPages).toBe(2);
  });

  it("lista vacia ⇒ una pagina", () => {
    const page = toUserPage([], { "x-total-count": "0" }, 1, 10);
    expect(page.totalItems).toBe(0);
    expect(page.totalPages).toBe(1);
  });
});
