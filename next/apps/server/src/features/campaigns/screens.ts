import type { CampaignCreationOptions, CampaignOverview, CampaignSession } from "@sweetroll/contracts";
import type { CommandResult } from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import type { After } from "../../platform/pages.ts";
import { isGm, reachOf } from "../../policy/campaigns.ts";
import { characterRules, readDecks, readNames } from "../characters/library.ts";
import { seatedCharacters } from "../characters/records.ts";
import { type CharacterServices, rulesFailure } from "../characters/services.ts";
import { playJson } from "../characters/sheet.ts";
import { listClaimableCharacters } from "./characters.ts";
import { enterCampaign } from "./commands.ts";
import { readCampaign } from "./lifecycle.ts";
import { notesSeen } from "./note-records.ts";
import { countWaitingProposals } from "./proposal-records.ts";
import type { OpenCampaign } from "./records.ts";
import { countShownTemplates } from "./template-records.ts";

// What the screens of a campaign show, each in one read.

/** More are not offered to one person at a time; the rest shows once these are taken. */
const MAX_OFFERED = 100;

export async function readOverview(
  services: CharacterServices,
  principal: Principal,
  campaignId: string,
): Promise<CommandResult<CampaignOverview>> {
  const { pool } = services;
  const { userId } = principal;
  const entered = await enterCampaign(pool, principal, campaignId);
  if (!entered.ok) return entered;
  const open = entered.result;
  const { seat } = open;
  const [campaign, { rules }, people, offered, items, proposals, prepared] = await Promise.all([
    readCampaign(services, principal, campaignId),
    readNames(pool, { composition: open.campaign.composition, placement: null }),
    listPeople(pool, campaignId),
    listClaimableCharacters(pool, campaignId, userId, { limit: MAX_OFFERED }),
    countShownTemplates(pool, campaignId, { reach: reachOf("template", seat.role), userId }),
    countWaitingProposals(pool, open, userId),
    isGm(seat.role) ? countPrepared(pool, open, userId) : null,
  ]);
  if (!campaign.ok) return campaign;
  const you = { userId, role: seat.role, generation: seat.generation };
  const result = {
    campaign: campaign.result,
    you,
    rules,
    people,
    offered: offered.items,
    items,
    proposals,
    prepared,
  };
  return { ok: true, replayed: false, result };
}

async function listPeople(tx: Queryable, campaignId: string): Promise<CampaignOverview["people"]> {
  type Person = CampaignOverview["people"][number];
  const { rows } = await tx.query<
    { user_id: string; name: string | null } & Pick<Person, "role" | "generation">
  >(
    `SELECT m.user_id, u.display_name AS name, m.role, m.generation
     FROM campaign_members m JOIN users u ON u.id = m.user_id
     WHERE m.campaign_id = $1 AND m.status = 'active'
     ORDER BY array_position(ARRAY['owner', 'co_gm', 'player'], m.role), lower(u.display_name), m.user_id`,
    [campaignId],
  );
  return rows.map(({ user_id: userId, ...person }) => ({ userId, ...person }));
}

/** How much a GM has prepared, as far as this GM sees it. */
async function countPrepared(
  tx: Queryable,
  { campaign: { campaignId }, seat }: OpenCampaign,
  userId: string,
): Promise<NonNullable<CampaignOverview["prepared"]>> {
  const notes = notesSeen(reachOf("note", seat.role), userId, 2);
  const { rows } = await tx.query<{
    characters: number;
    played: number;
    notes: number;
    shared_notes: number;
    scenes: number;
    shown: string | null;
    latest: string | null;
    displays: number;
    invitations: number;
    until: Date | null;
  }>(
    `SELECT ch.characters, ch.played, n.notes, n.shared_notes, i.invitations, i.until,
       (SELECT count(*)::integer FROM scenes s WHERE s.campaign_id = $1) AS scenes,
       (SELECT n.scene_id FROM shown_scenes n WHERE n.campaign_id = $1) AS shown,
       (SELECT s.id FROM scenes s WHERE s.campaign_id = $1 ORDER BY s.created_at DESC, s.id DESC LIMIT 1) AS latest,
       (SELECT count(*)::integer FROM displays d WHERE d.campaign_id = $1 AND d.revoked_at IS NULL) AS displays
     FROM
       (SELECT count(*)::integer AS characters, count(*) FILTER (WHERE EXISTS
          (SELECT 1 FROM character_controllers k WHERE k.character_id = ch.id))::integer AS played
        FROM characters ch WHERE ch.campaign_id = $1 AND ch.lifecycle = 'active') ch,
       (SELECT count(*)::integer AS notes, count(*) FILTER
          (WHERE n.audience IN ('all_players', 'selected_players'))::integer AS shared_notes
        FROM campaign_notes n WHERE n.campaign_id = $1 AND n.deleted_at IS NULL AND ${notes.sql}) n,
       (SELECT count(*)::integer AS invitations, min(i.expires_at) AS until FROM campaign_invitations i
        WHERE i.campaign_id = $1 AND i.status = 'pending' AND i.expires_at > now()) i`,
    [campaignId, ...notes.params],
  );
  const [row] = rows;
  if (row === undefined) throw new Error("Counting gives one row.");
  const { shared_notes: sharedNotes, shown, latest, until, ...counts } = row;
  return {
    ...counts,
    sharedNotes,
    shownSceneId: shown,
    latestSceneId: latest,
    invitationsUntil: until?.toISOString() ?? null,
  };
}

/** The characters at the table as their sheets show them: all of them for a GM, for a player those they control. */
export async function readSession(
  services: CharacterServices,
  principal: Principal,
  campaignId: string,
  page: After,
): Promise<CommandResult<{ session: Omit<CampaignSession, "nextCursor">; last: string[] | null }>> {
  const { pool } = services;
  const entered = await enterCampaign(pool, principal, campaignId);
  if (!entered.ok) return entered;
  const { campaign, seat } = entered.result;
  const place = { campaignId, campaign: campaign.status, role: seat.role, userId: principal.userId };
  const { items, last } = await seatedCharacters(pool, place, page);
  const characters = [];
  for (const character of items) {
    const play = await playJson(services, principal, character);
    if (!play.ok) return play;
    characters.push(play.result);
  }
  const [first] = items;
  if (first === undefined)
    return { ok: true, replayed: false, result: { session: { characters, decks: [] }, last } };
  // They are all played with the rules of the campaign, and share its decks.
  const rules = await characterRules(services, first);
  if (!rules.ok) return rules;
  const decks = await readDecks(pool, rules.result, first);
  return { ok: true, replayed: false, result: { session: { characters, decks }, last } };
}

/** What a new character can be made from, by the rules of the campaign with its extensions. */
export async function readCreationOptions(
  services: CharacterServices,
  principal: Principal,
  campaignId: string,
): Promise<CommandResult<CampaignCreationOptions>> {
  const entered = await enterCampaign(services.pool, principal, campaignId);
  if (!entered.ok) return entered;
  const { systemVersionId: versionId, extensions } = entered.result.campaign.composition;
  const described = await services.runtime.describeVersion({ versionId, extensions });
  if (!described.ok) return rulesFailure(described.error);
  const entities = described.value.entities.map(({ id, label, kind, presets }) => ({
    id,
    label,
    kind,
    ...(presets && { presets }),
  }));
  return { ok: true, replayed: false, result: { entities } };
}
