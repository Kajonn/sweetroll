import { type Principal, hasScope } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { campaignRights, isGm } from "../../policy/campaigns.ts";
import { openCampaign } from "./records.ts";

/** What is said about characters is for a token that may read them. */
const ABOUT_CHARACTERS: ReadonlySet<string> = new Set(["character", "decks", "physical_roll", "roll"]);

/** What a member hears of a campaign. */
export async function campaignHearing(tx: Queryable, principal: Principal, campaignId: string) {
  const open = await openCampaign(tx, principal, campaignId);
  if (open === undefined || !campaignRights(principal, open.seat.role).read) return undefined;
  const characters = hasScope(principal, "characters:read");
  return {
    userId: principal.userId,
    gm: isGm(open.seat.role),
    topics: [`campaign:${open.campaign.campaignId}`] as const,
    wants: ({ type }: { readonly type: string }) => characters || !ABOUT_CHARACTERS.has(type),
  };
}
