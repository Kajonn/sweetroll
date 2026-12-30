import type { Lifecycle } from "@sweetroll/contracts";
import { describe, expect, it } from "vitest";
import { type Principal, sessionPrincipal, tokenPrincipal } from "../kernel/principal.ts";
import { characterRights, playable } from "./characters.ts";

const OWNER = "owner";
const STRANGER = "stranger";
const people: Record<string, (userId: string) => Principal> = {
  session: sessionPrincipal,
  "write token": (userId) => tokenPrincipal(userId, ["characters:write"]),
  "read token": (userId) => tokenPrincipal(userId, ["characters:read"]),
  "systems token": (userId) => tokenPrincipal(userId, ["systems:read", "systems:write"]),
  "campaigns token": (userId) => tokenPrincipal(userId, ["campaigns:read", "campaigns:write"]),
};

/** The rights of each person by role, as r(ead) c(hange). */
const TABLE: readonly [who: string, role: string, rights: string][] = [
  ["session", OWNER, "rc"],
  ["session", STRANGER, "--"],
  ["write token", OWNER, "rc"],
  ["write token", STRANGER, "--"],
  ["read token", OWNER, "r-"],
  ["read token", STRANGER, "--"],
  ["systems token", OWNER, "--"],
  ["systems token", STRANGER, "--"],
  ["campaigns token", OWNER, "--"],
  ["campaigns token", STRANGER, "--"],
];
const LIFECYCLES: readonly Lifecycle[] = ["active", "archived"];

describe("character policy", () => {
  describe.each(LIFECYCLES)("of an %s character", (lifecycle) => {
    it.each(TABLE)("gives a %s of the %s %s", (who, role, rights) => {
      const { read, change } = characterRights(people[who]?.(role) as Principal, {
        ownerId: OWNER,
        lifecycle,
      });
      expect(`${read ? "r" : "-"}${change ? "c" : "-"}`).toBe(rights);
    });

    it("is played only while active", () => {
      expect(playable({ ownerId: OWNER, lifecycle })).toBe(lifecycle === "active");
    });
  });

  it("covers every person and role", () => {
    const all = Object.keys(people).flatMap((who) => [OWNER, STRANGER].map((role) => `${who} ${role}`));
    expect(TABLE.map(([who, role]) => `${who} ${role}`).sort()).toEqual(all.sort());
  });
});
