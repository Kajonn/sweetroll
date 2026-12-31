import type { Lifecycle, MemberRole } from "@sweetroll/contracts";
import { describe, expect, it } from "vitest";
import { type Principal, sessionPrincipal, tokenPrincipal } from "../kernel/principal.ts";
import { characterRights, playable } from "./characters.ts";

const PERSON = "person";
const people: Record<string, Principal> = {
  session: sessionPrincipal(PERSON),
  "write token": tokenPrincipal(PERSON, ["characters:write"]),
  "read token": tokenPrincipal(PERSON, ["characters:read"]),
  "systems token": tokenPrincipal(PERSON, ["systems:read", "systems:write"]),
  "campaigns token": tokenPrincipal(PERSON, ["campaigns:read", "campaigns:write"]),
};

const seated = (role: MemberRole | null, controls: boolean) => ({
  ownerId: null,
  seat: { campaign: "active" as const, role, controls },
});

/** Everything a person can be to a character, with their rights as r(ead) c(hange) m(anage) o(wn). */
const STANDINGS: Record<string, { facts: Parameters<typeof characterRights>[1]; rights: string }> = {
  "its owner": { facts: { ownerId: PERSON, seat: null }, rights: "rcmo" },
  "a stranger": { facts: { ownerId: "someone else", seat: null }, rights: "----" },
  "the campaign's owner": { facts: seated("owner", false), rights: "rcm-" },
  "a co-GM": { facts: seated("co_gm", false), rights: "rcm-" },
  "a GM who plays it": { facts: seated("co_gm", true), rights: "rcm-" },
  "the player who plays it": { facts: seated("player", true), rights: "rc--" },
  "another player": { facts: seated("player", false), rights: "----" },
  "someone who left": { facts: seated(null, true), rights: "----" },
  "someone from outside": { facts: seated(null, false), rights: "----" },
};

/** Which of those rights each way of signing in can use. */
const USABLE: Record<string, string> = {
  session: "rcmo",
  "write token": "rcmo",
  "read token": "r",
  "systems token": "",
  "campaigns token": "",
};

const lettersOf = (rights: ReturnType<typeof characterRights>) =>
  [rights.read && "r", rights.change && "c", rights.manage && "m", rights.own && "o"]
    .map((right) => right || "-")
    .join("");

describe("character policy", () => {
  describe.each(Object.keys(people))("with a %s", (who) => {
    it.each(Object.keys(STANDINGS))("gives %s their rights", (standing) => {
      const { facts, rights } = STANDINGS[standing]!;
      const expected = [...rights].map((right) => (USABLE[who]!.includes(right) ? right : "-")).join("");
      expect(lettersOf(characterRights(people[who]!, facts))).toBe(expected);
    });
  });

  it("lets a character be played only while it and its campaign are active", () => {
    const states: Lifecycle[] = ["active", "archived"];
    const seat = (campaign: Lifecycle) => ({ campaign, role: "player" as const, controls: true });
    expect(states.map((lifecycle) => playable({ lifecycle, seat: null }))).toEqual([true, false]);
    expect(
      states.flatMap((lifecycle) => states.map((campaign) => playable({ lifecycle, seat: seat(campaign) }))),
    ).toEqual([true, false, false, false]);
  });
});
