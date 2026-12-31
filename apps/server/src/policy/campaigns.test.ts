import type { MemberRole } from "@sweetroll/contracts";
import { describe, expect, it } from "vitest";
import { isIn } from "../kernel/changes.ts";
import { sessionPrincipal, tokenPrincipal } from "../kernel/principal.ts";
import { audienceOf, campaignRights, narrower, previewReach, reachOf, type Shown } from "./campaigns.ts";

const people = {
  session: sessionPrincipal("person"),
  "write token": tokenPrincipal("person", ["campaigns:write"]),
  "read token": tokenPrincipal("person", ["campaigns:read"]),
  "characters token": tokenPrincipal("person", ["characters:read", "characters:write"]),
};
const ROLES: readonly (MemberRole | null)[] = ["owner", "co_gm", "player", null];

/** The rights of each role, as r(ead) a(ct) g(M) o(wn), for the owner, a co-GM, a player and an outsider. */
const RIGHTS: Record<keyof typeof people, readonly [string, string, string, string]> = {
  session: ["rago", "rag-", "ra--", "----"],
  "write token": ["rago", "rag-", "ra--", "----"],
  "read token": ["r---", "r---", "r---", "----"],
  "characters token": ["----", "----", "----", "----"],
};

describe("campaign policy", () => {
  it.each(Object.keys(people) as (keyof typeof people)[])("gives a %s the rights of its role", (who) => {
    const letters = ROLES.map((role) => {
      const { read, act, run, own } = campaignRights(people[who], role);
      return [read && "r", act && "a", run && "g", own && "o"].map((right) => right || "-").join("");
    });
    expect(letters).toEqual(RIGHTS[who]);
  });

  /** For each audience: how a GM comes to see it, how a player does, and how a GM who previews a player. */
  const SEEN: Record<Shown, Record<string, readonly [gm: string, player: string, preview: string]>> = {
    note: {
      all_players: ["all", "all", "all"],
      selected_players: ["all", "named", "named"],
      gm_only: ["all", "-", "-"],
      owner_only: ["own", "own", "-"],
    },
    template: {
      all_players: ["all", "all", "all"],
      selected_players: ["all", "named", "named"],
      gm_only: ["all", "-", "-"],
    },
    roll: {
      campaign: ["all", "all", "all"],
      gm_only: ["all", "own", "-"],
      owner_only: ["own", "own", "-"],
    },
  };

  it.each(Object.keys(SEEN) as Shown[])("shows each %s to its audience", (kind) => {
    const views = [reachOf(kind, "co_gm"), reachOf(kind, "player"), previewReach(kind, "player")];
    const table = Object.keys(SEEN[kind]).map((audience) => [
      audience,
      views.map(
        (reach) => (["all", "named", "own"] as const).find((way) => reach[way].includes(audience)) ?? "-",
      ),
    ]);
    expect(Object.fromEntries(table)).toEqual(SEEN[kind]);
    expect(reachOf(kind, "owner")).toEqual(reachOf(kind, "co_gm"));
  });

  it.each(Object.keys(SEEN) as Shown[])("announces each %s to the same people", (kind) => {
    const ways = { all: "someone", named: "a named one", own: "the owner" };
    for (const audience of Object.keys(SEEN[kind])) {
      const heardBy = audienceOf(kind, audience as never, { ownerId: ways.own, named: [ways.named] });
      for (const role of ["co_gm", "player"] as const) {
        const reach = reachOf(kind, role);
        for (const userId of Object.values(ways)) {
          const sees =
            reach.all.includes(audience) ||
            (reach.named.includes(audience) && userId === ways.named) ||
            (reach.own.includes(audience) && userId === ways.own);
          expect([audience, role, userId, isIn(heardBy, { userId, gm: role === "co_gm" })]).toEqual([
            audience,
            role,
            userId,
            sees,
          ]);
        }
      }
    }
  });

  it("takes the narrower of two audiences", () => {
    expect(narrower("campaign", "gm_only")).toBe("gm_only");
    expect(narrower("owner_only", "campaign")).toBe("owner_only");
    expect(narrower("campaign", "campaign")).toBe("campaign");
  });
});
