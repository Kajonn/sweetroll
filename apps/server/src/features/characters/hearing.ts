import type { Announcement, Topic } from "../../kernel/changes.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { campaignRights, isGm } from "../../policy/campaigns.ts";
import { openCharacter } from "./sheet.ts";

/** What a sheet shows of the campaign that the character is in. */
const OF_THE_CAMPAIGN: ReadonlySet<string> = new Set(["campaign", "decks"]);
/** What the others at the table do, which a sheet tells of for a moment. */
const AT_THE_TABLE: ReadonlySet<string> = new Set(["content", "roll"]);

/** What someone hears who reads a character. */
export async function characterHearing(tx: Queryable, principal: Principal, characterId: string) {
  const character = await openCharacter(tx, principal, characterId);
  if (character === undefined) return undefined;
  const { placement, seat } = character;
  const own: Topic = `character:${character.characterId}`;
  const campaign: Topic[] = placement === null ? [] : [`campaign:${placement.campaignId}`];
  const atTable = seat !== null && seat.role !== null && campaignRights(principal, seat.role).read;
  return {
    userId: principal.userId,
    gm: isGm(seat?.role),
    topics: [own, ...campaign],
    // A roll of the character itself is announced on both, and told once.
    wants: ({ topic, type, characterId: roller }: Announcement) =>
      topic === own ||
      OF_THE_CAMPAIGN.has(type) ||
      (atTable && AT_THE_TABLE.has(type) && roller !== character.characterId),
  };
}
