import type { Lifecycle, LibraryCharacter, MemberRole } from "@sweetroll/contracts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import { characterRights, playable } from "../../policy/characters.ts";
import type { CharacterArt } from "./records.ts";

type Row = {
  id: string;
  owner_id: string | null;
  name: string;
  system_name: string;
  portrait: CharacterArt["portrait"];
  revision: number;
  lifecycle: Lifecycle;
  updated_at: Date;
  campaign_id: string | null;
  campaign_title: string | null;
  campaign_status: Lifecycle | null;
  role: MemberRole | null;
};

/**
 * The characters `ch` that the person $1 plays, with their campaign `c` and
 * their membership `m` of it: their own, and those they control in campaigns.
 * A GM finds the others in the campaign.
 */
export const PLAYED = `(SELECT id FROM characters WHERE owner_id = $1
     UNION SELECT character_id FROM character_controllers WHERE user_id = $1) mine
   JOIN characters ch ON ch.id = mine.id
   LEFT JOIN campaigns c ON c.id = ch.campaign_id
   LEFT JOIN campaign_members m
     ON m.campaign_id = ch.campaign_id AND m.user_id = $1 AND m.status = 'active'`;
export const IS_PLAYED = "(ch.owner_id = $1 OR m.role IS NOT NULL)";

/** The characters that a person plays, the last changed first. */
export async function listPlayedCharacters(
  tx: Queryable,
  principal: Principal,
  { lifecycle }: { readonly lifecycle?: Lifecycle | undefined },
  { limit, after }: After,
) {
  const { rows } = await tx.query<Row>(
    `SELECT ch.id, ch.owner_id, ch.name, s.name AS system_name, ch.art->'portrait' AS portrait, ch.revision,
            ch.lifecycle, ch.updated_at, ch.campaign_id, c.title AS campaign_title,
            c.status AS campaign_status, m.role
     FROM ${PLAYED}
       JOIN system_versions v ON v.id = ch.system_version_id
       JOIN systems s ON s.id = v.system_id
     WHERE ${IS_PLAYED}
       AND ($2::text IS NULL OR ch.lifecycle = $2)
       AND ($3::timestamptz IS NULL OR (ch.updated_at, ch.id) < ($3, $4::uuid))
     ORDER BY ch.updated_at DESC, ch.id DESC LIMIT $5`,
    [principal.userId, lifecycle ?? null, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
  );
  return pageOf(
    rows,
    limit,
    (row): LibraryCharacter => {
      const { campaign_id: campaignId, campaign_status: campaign } = row;
      const seat = campaign && { campaign, role: row.role, controls: true };
      const { manage, own } = characterRights(principal, { ownerId: row.owner_id, seat });
      return {
        characterId: row.id,
        name: row.name,
        systemName: row.system_name,
        campaign: campaignId === null ? null : { campaignId, title: row.campaign_title ?? "" },
        portraitFileId: row.portrait.image?.fileId ?? null,
        revision: row.revision,
        lifecycle: row.lifecycle,
        playable: playable({ lifecycle: row.lifecycle, seat }),
        rights: { manage, own },
        updatedAt: row.updated_at.toISOString(),
      };
    },
    (row) => [row.updated_at.toISOString(), row.id],
  );
}
