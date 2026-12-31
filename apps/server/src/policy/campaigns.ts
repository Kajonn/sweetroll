import type { Lifecycle, MemberRole } from "@sweetroll/contracts";
import type { Audience } from "../kernel/changes.ts";
import { hasScope, type Principal } from "../kernel/principal.ts";

// Who may do what in a campaign, and what of it each person sees. A person
// who is not a member, or no longer, has no role: for them the campaign does
// not exist. A member who may not do something is told so.

/** What a person is in a campaign now. */
export type Seat = { readonly role: MemberRole; readonly generation: number };

export type CampaignRights = {
  /** Read the campaign, its people and what is shown to this person. */
  readonly read: boolean;
  /** Take part: write notes, propose items, bring a character, leave. */
  readonly act: boolean;
  /** Run the campaign as one of its GMs. */
  readonly run: boolean;
  /** Decide who the GMs are. */
  readonly own: boolean;
};

export const isGm = (role: MemberRole | null | undefined): boolean => role === "owner" || role === "co_gm";

export function campaignRights(principal: Principal, role: MemberRole | null): CampaignRights {
  const act = role !== null && hasScope(principal, "campaigns:write");
  return {
    read: role !== null && hasScope(principal, "campaigns:read"),
    act,
    run: act && isGm(role),
    own: act && role === "owner",
  };
}

/** An archived campaign can be read, left and recovered, and nothing else. */
export const isOpen = (campaign: { readonly status: Lifecycle }): boolean => campaign.status === "active";

/**
 * How a person comes to see something: everyone in their role does, they were
 * named, or it is their own. Null when not at all.
 */
type Way = "all" | "named" | "own" | null;

/** For everything with an audience: how GMs see it, and how players do. */
const AUDIENCES = {
  note: {
    all_players: { gm: "all", player: "all" },
    selected_players: { gm: "all", player: "named" },
    gm_only: { gm: "all", player: null },
    owner_only: { gm: "own", player: "own" },
  },
  template: {
    all_players: { gm: "all", player: "all" },
    selected_players: { gm: "all", player: "named" },
    gm_only: { gm: "all", player: null },
  },
  roll: {
    campaign: { gm: "all", player: "all" },
    gm_only: { gm: "all", player: "own" },
    owner_only: { gm: "own", player: "own" },
  },
} as const satisfies Record<string, Record<string, { gm: Way; player: Way }>>;

export type Shown = keyof typeof AUDIENCES;
export type AudienceOf<Kind extends Shown> = keyof (typeof AUDIENCES)[Kind] & string;

/** The audiences that a person sees, by how they come to see them. */
export type Reach = {
  readonly all: readonly string[];
  readonly named: readonly string[];
  readonly own: readonly string[];
};

export function reachOf(kind: Shown, role: MemberRole): Reach {
  const entries = Object.entries<{ gm: Way; player: Way }>(AUDIENCES[kind]);
  const seen = (way: Way) =>
    entries.filter(([, ways]) => ways[isGm(role) ? "gm" : "player"] === way).map(([audience]) => audience);
  return { all: seen("all"), named: seen("named"), own: seen("own") };
}

/** Who sees a thing: the same table, read the other way. */
export function audienceOf<Kind extends Shown>(
  kind: Kind,
  audience: AudienceOf<Kind>,
  { ownerId, named = [] }: { readonly ownerId: string; readonly named?: readonly string[] },
): Audience {
  const { gm, player } = (AUDIENCES[kind] as Record<string, { gm: Way; player: Way }>)[audience] ?? {
    gm: null,
    player: null,
  };
  if (gm === "all" && player === "all") return "everyone";
  return {
    gms: gm === "all",
    people: [...(player === "named" ? named : []), ...([gm, player].includes("own") ? [ownerId] : [])],
  };
}

/** What a GM sees who looks at the campaign as another member: not what is that member's own. */
export const previewReach = (kind: Shown, role: MemberRole): Reach => ({ ...reachOf(kind, role), own: [] });

/** The audience that fewer people see, of two for a roll. */
export function narrower(a: AudienceOf<"roll">, b: AudienceOf<"roll">): AudienceOf<"roll"> {
  const order: readonly AudienceOf<"roll">[] = ["owner_only", "gm_only", "campaign"];
  return order.indexOf(a) <= order.indexOf(b) ? a : b;
}
