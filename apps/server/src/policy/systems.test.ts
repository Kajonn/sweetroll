import type { Access, Lifecycle } from "@sweetroll/contracts";
import { describe, expect, it } from "vitest";
import { type Principal, sessionPrincipal, tokenPrincipal } from "../kernel/principal.ts";
import { mayUseVersion, systemRights } from "./systems.ts";

const OWNER = "owner";
const STRANGER = "stranger";
const people: Record<string, (userId: string) => Principal> = {
  session: sessionPrincipal,
  "write token": (userId) => tokenPrincipal(userId, ["systems:write"]),
  "read token": (userId) => tokenPrincipal(userId, ["systems:read"]),
  "characters token": (userId) => tokenPrincipal(userId, ["characters:write"]),
};

/** The rights of each person by role, access and lifecycle, as r(ead) a(uthor) c(lone) d(iscover) u(se). */
const TABLE: readonly [who: string, role: string, access: Access, lifecycle: Lifecycle, rights: string][] = [
  ["session", OWNER, "private", "active", "racdu"],
  ["session", OWNER, "link", "active", "racdu"],
  ["session", OWNER, "public", "active", "racdu"],
  ["session", OWNER, "private", "archived", "rac--"],
  ["session", OWNER, "link", "archived", "rac--"],
  ["session", OWNER, "public", "archived", "rac--"],
  ["session", STRANGER, "private", "active", "-----"],
  ["session", STRANGER, "link", "active", "----u"],
  ["session", STRANGER, "public", "active", "---du"],
  ["session", STRANGER, "private", "archived", "-----"],
  ["session", STRANGER, "link", "archived", "-----"],
  ["session", STRANGER, "public", "archived", "-----"],
  ["write token", OWNER, "private", "active", "racdu"],
  ["write token", STRANGER, "public", "active", "---du"],
  ["read token", OWNER, "private", "active", "r--du"],
  ["read token", OWNER, "private", "archived", "r----"],
  ["read token", STRANGER, "link", "active", "----u"],
  ["characters token", OWNER, "private", "active", "---du"],
  ["characters token", STRANGER, "private", "active", "-----"],
  ["characters token", STRANGER, "public", "active", "---du"],
];

function letters(rights: ReturnType<typeof systemRights>): string {
  const { read, author, clone, discover, use } = rights;
  return [read && "r", author && "a", clone && "c", discover && "d", use && "u"]
    .map((letter) => letter || "-")
    .join("");
}

describe("system policy", () => {
  it.each(TABLE)("gives a %s of the %s of a %s, %s system %s", (who, role, access, lifecycle, rights) => {
    const principal = people[who]?.(role) as Principal;
    expect(letters(systemRights(principal, { ownerId: OWNER, access, lifecycle }))).toBe(rights);
  });

  it("covers every role, access and lifecycle for a session", () => {
    const covered = TABLE.filter(([who]) => who === "session").map((row) => row.slice(1, 4).join());
    const all = [OWNER, STRANGER].flatMap((role) =>
      ["private", "link", "public"].flatMap((access) =>
        ["active", "archived"].map((state) => [role, access, state].join()),
      ),
    );
    expect(covered.sort()).toEqual(all.sort());
  });

  it("lets anyone clone and use a starter template, but not read it as its author", () => {
    const template = { ownerId: null, access: "link", lifecycle: "active" } as const;
    expect(letters(systemRights(sessionPrincipal(STRANGER), template))).toBe("--c-u");
    expect(letters(systemRights(tokenPrincipal(STRANGER, ["systems:read"]), template))).toBe("----u");
  });

  it("closes a deprecated version to new use, also for its owner", () => {
    const system = { ownerId: OWNER, access: "public", lifecycle: "active" } as const;
    const owner = sessionPrincipal(OWNER);
    expect(mayUseVersion(owner, system, { lifecycle: "published" })).toBe(true);
    expect(mayUseVersion(owner, system, { lifecycle: "deprecated" })).toBe(false);
    expect(mayUseVersion(owner, { ...system, lifecycle: "archived" }, { lifecycle: "published" })).toBe(
      false,
    );
  });
});
