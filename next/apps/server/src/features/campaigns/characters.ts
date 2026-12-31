import { randomUUID } from "node:crypto";
import type { CampaignCharacterPage, CharacterSheet, ClaimableCharacterPage } from "@sweetroll/contracts";
import { sameComposition } from "@sweetroll/rules";
import type { CharacterStateV1 } from "@sweetroll/rules/documents";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  findReplay,
  reject,
  runCommand,
  staleRevision,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import { isGm } from "../../policy/campaigns.ts";
import { characterChanged, characterEvent } from "../characters/events.ts";
import { type CharacterRecord, insertCharacter, NO_ART } from "../characters/records.ts";
import { type CharacterServices, rulesFailure } from "../characters/services.ts";
import { readSheet } from "../characters/sheet.ts";
import { campaignChanged } from "./changes.ts";
import {
  campaignTrace,
  changedCampaign,
  enterCampaign,
  type OnCampaign,
  onCampaign,
  refuseClosed,
} from "./commands.ts";
import {
  activeMembers,
  type CampaignRecord,
  type OpenCampaign,
  openCampaign,
  saveCampaign,
} from "./records.ts";

// The characters of a campaign: listing them and making new ones.

const MAX_CHARACTERS = 200;

type ListedRow = {
  id: string;
  name: string;
  entity_id: string;
  system_version_id: string;
  revision: number;
  lifecycle: CharacterRecord["lifecycle"];
  placement_generation: number;
  controllers: string[];
  offered_to: string[];
  return_owner_id: string | null;
  portrait_file_id: string | null;
  created_at: Date;
  updated_at: Date;
};

/** The characters of a campaign, the newest first: all of them for a GM, for a player those they control. */
export async function listCampaignCharacters(
  tx: Queryable,
  { campaign, seat }: OpenCampaign,
  userId: string,
  { limit, after }: After,
) {
  const { campaignId } = campaign;
  const { rows } = await tx.query<ListedRow>(
    `SELECT * FROM (
       SELECT ch.id, ch.name, ch.entity_id, ch.system_version_id, ch.revision, ch.lifecycle,
              ch.placement_generation, ch.created_at, ch.updated_at, ch.return_owner_id,
              ch.art->'portrait'->'image'->>'fileId' AS portrait_file_id,
              ARRAY(SELECT d.user_id FROM character_designations d
                    WHERE $2 AND d.character_id = ch.id AND NOT EXISTS
                      (SELECT 1 FROM character_controllers k
                       WHERE k.character_id = ch.id AND k.user_id = d.user_id)
                    ORDER BY d.user_id) AS offered_to,
              ARRAY(SELECT k.user_id FROM character_controllers k
                    WHERE k.character_id = ch.id ORDER BY k.user_id) AS controllers
       FROM characters ch WHERE ch.campaign_id = $1) AS listed
     WHERE ($2 OR $3::uuid = ANY(controllers))
       AND ($4::timestamptz IS NULL OR (created_at, id) < ($4, $5::uuid))
     ORDER BY created_at DESC, id DESC LIMIT $6`,
    [campaignId, isGm(seat.role), userId, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
  );
  return pageOf(
    rows,
    limit,
    (row): CampaignCharacterPage["characters"][number] => ({
      characterId: row.id,
      campaignId,
      name: row.name,
      entityDefinitionId: row.entity_id,
      systemVersionId: row.system_version_id,
      revision: row.revision,
      lifecycle: row.lifecycle,
      placementGeneration: row.placement_generation,
      controllers: row.controllers,
      broughtBy: row.return_owner_id,
      offeredTo: row.offered_to,
      portraitFileId: row.portrait_file_id,
      updatedAt: row.updated_at.toISOString(),
    }),
    (row) => [row.created_at.toISOString(), row.id],
  );
}

/** The characters that are offered to a person and that they do not control yet. */
export async function listClaimableCharacters(
  tx: Queryable,
  campaignId: string,
  userId: string,
  { limit, after }: After,
) {
  const { rows } = await tx.query<Pick<ListedRow, "id" | "name" | "revision" | "lifecycle" | "created_at">>(
    `SELECT ch.id, ch.name, ch.revision, ch.lifecycle, ch.created_at
     FROM character_designations d JOIN characters ch ON ch.id = d.character_id
     WHERE d.user_id = $2 AND ch.campaign_id = $1
       AND NOT EXISTS (SELECT 1 FROM character_controllers k
                       WHERE k.character_id = ch.id AND k.user_id = $2)
       AND ($3::timestamptz IS NULL OR (ch.created_at, ch.id) < ($3, $4::uuid))
     ORDER BY ch.created_at DESC, ch.id DESC LIMIT $5`,
    [campaignId, userId, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
  );
  return pageOf(
    rows,
    limit,
    (row): ClaimableCharacterPage["characters"][number] => ({
      characterId: row.id,
      name: row.name,
      revision: row.revision,
      lifecycle: row.lifecycle,
    }),
    (row) => [row.created_at.toISOString(), row.id],
  );
}

/** Whether the campaign has room for another character. */
export async function hasRoom(tx: Queryable, campaignId: string): Promise<boolean> {
  const { rows } = await tx.query<{ count: number }>(
    "SELECT count(*)::integer AS count FROM characters WHERE campaign_id = $1",
    [campaignId],
  );
  return (rows[0]?.count ?? 0) < MAX_CHARACTERS;
}

export const refuseFull = (room: boolean) =>
  room ? undefined : reject("conflict", `A campaign has room for ${MAX_CHARACTERS} characters.`);

/**
 * The answer of a command that puts a character somewhere: its sheet as it is
 * now. A retry gets it only while the person may still read it.
 */
export async function placedSheet(
  services: CharacterServices,
  principal: Principal,
  outcome: CommandResult<{ readonly characterId: string }>,
): Promise<CommandResult<CharacterSheet>> {
  if (!outcome.ok) return outcome;
  const sheet = await readSheet(services, principal, outcome.result.characterId);
  return sheet.ok ? { ...sheet, replayed: outcome.replayed } : sheet;
}

export type CreateCampaignCharacter = OnCampaign & {
  readonly name: string;
  readonly entityDefinitionId: string;
  readonly initialValues?: Readonly<Record<string, unknown>> | undefined;
  readonly presetId?: string | undefined;
  readonly controllerUserIds?: readonly string[] | undefined;
};
type NewCharacter = {
  readonly request: CreateCampaignCharacter;
  readonly characterId: string;
  /** The campaign's rules, which the state was made with. */
  readonly composition: CampaignRecord["composition"];
  readonly state: CharacterStateV1;
};
type Creating = OpenCampaign & { readonly controllers: ReadonlySet<string>; readonly room: boolean };
type Created = { readonly campaign: CampaignRecord; readonly character: CharacterRecord };

const createFeature: Feature<NewCharacter, Creating, Created, { characterId: string }> = {
  ...onCampaign,
  kind: "campaign.create_character",
  receiptInput: ({ request }) => request,
  async load(tx, { request }, principal) {
    const open = await openCampaign(tx, principal, request.campaignId, "alone");
    if (open === undefined) return undefined;
    const { campaignId } = open.campaign;
    const members = await activeMembers(tx, campaignId, request.controllerUserIds ?? []);
    return { ...open, controllers: new Set(members.keys()), room: await hasRoom(tx, campaignId) };
  },
  decide(open, { request, characterId, composition, state }, { principal, now }) {
    const { campaign, seat } = open;
    const refused = refuseClosed(open) ?? refuseFull(open.room);
    if (refused !== undefined) return refused;
    if (!sameComposition(campaign.composition, composition)) return staleRevision(campaign.revision);
    const wanted = request.controllerUserIds?.map((id) => id.toLowerCase());
    const own = [principal.userId];
    if (!isGm(seat.role) && wanted !== undefined && wanted.join() !== own.join()) {
      return reject("bad_request", "A player controls the character they make, and nobody else does.");
    }
    if (wanted?.some((id) => !open.controllers.has(id))) return notMembers;
    const time = now.toISOString();
    const character: CharacterRecord = {
      characterId,
      ownerId: null,
      placement: {
        campaignId: campaign.campaignId,
        returnOwnerId: null,
        controllers: isGm(seat.role) ? (wanted ?? []) : own,
      },
      placementGeneration: 1,
      name: request.name.trim(),
      entityDefinitionId: request.entityDefinitionId,
      composition,
      previousComposition: null,
      state,
      art: NO_ART,
      revision: 1,
      lifecycle: "active",
      createdAt: time,
      updatedAt: time,
    };
    const { entityDefinitionId } = character;
    const event = characterEvent(character, "character_campaign_created", { entityDefinitionId });
    const trace = campaignTrace(campaign.campaignId, "character_campaign_created", { characterId });
    const next = changedCampaign(campaign, now, "access");
    return {
      ok: true,
      change: { campaign: next, character },
      result: { characterId },
      ...event,
      announce: [campaignChanged(next), ...characterChanged(character)],
      audit: [...event.audit, ...trace.audit],
    };
  },
  async save(tx, { campaign }, next) {
    await insertCharacter(tx, next.character);
    await saveCampaign(tx, campaign, next.campaign);
  },
};

export const notMembers = reject("bad_request", "Only members of the campaign can play its characters.");

export async function createCampaignCharacter(
  services: CharacterServices,
  principal: Principal,
  request: CreateCampaignCharacter,
  meta: CommandMeta,
): Promise<CommandResult<CharacterSheet>> {
  const entered = await enterCampaign(services.pool, principal, request.campaignId);
  if (!entered.ok) return entered;
  const replayed = await findReplay<{ characterId: string }>(
    services,
    createFeature,
    principal,
    request,
    meta,
  );
  if (replayed !== undefined) return placedSheet(services, principal, replayed);

  const { composition } = entered.result.campaign;
  const { entityDefinitionId, initialValues, presetId } = request;
  const resolved = await services.runtime.resolve({
    versionId: composition.systemVersionId,
    extensions: composition.extensions,
    entityId: entityDefinitionId,
    intent: {
      kind: "initialize",
      ...(initialValues && { values: initialValues }),
      ...(presetId !== undefined && { preset: presetId }),
    },
  });
  if (!resolved.ok) return rulesFailure(resolved.error);
  const command = { request, characterId: randomUUID(), composition, state: resolved.value.state };
  const outcome = await runCommand(services.kernel, createFeature, principal, command, meta);
  return placedSheet(services, principal, outcome);
}
