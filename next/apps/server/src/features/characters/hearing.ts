import type { Announcement, Topic } from "../../kernel/changes.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { isGm } from "../../policy/campaigns.ts";
import { openCharacter } from "./sheet.ts";

/** What a sheet shows of the campaign that the character is in. */
const OF_THE_CAMPAIGN: ReadonlySet<string> = new Set(["campaign", "decks"]);

/** What someone hears who reads a character. */
export async function characterHearing(tx: Queryable, principal: Principal, characterId: string) {
  const character = await openCharacter(tx, principal, characterId);
  if (character === undefined) return undefined;
  const { placement, seat } = character;
  const own: Topic = `character:${character.characterId}`;
  const campaign: Topic[] = placement === null ? [] : [`campaign:${placement.campaignId}`];
  return {
    userId: principal.userId,
    gm: isGm(seat?.role),
    topics: [own, ...campaign],
    wants: ({ topic, type }: Announcement) => topic === own || OF_THE_CAMPAIGN.has(type),
  };
}
