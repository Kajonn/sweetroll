import type { CharacterSheet, Composition } from "@sweetroll/contracts";
import { canonicalComposition, sameComposition } from "@sweetroll/rules";
import type { PoolClient } from "pg";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  failure,
  findReplay,
  type Rejection,
  reject,
  runCommand,
  staleRevision,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { isGm } from "../../policy/campaigns.ts";
import { characterChanged, characterEvent } from "../characters/events.ts";
import {
  type CharacterRecord,
  findCharacter,
  campaignCharacters,
  holdCharacter,
  type Placement,
  saveCharacter,
} from "../characters/records.ts";
import type { CharacterServices } from "../characters/services.ts";
import { hasRoom, notMembers, placedSheet, refuseFull } from "./characters.ts";
import { campaignChanged } from "./changes.ts";
import {
  campaignTrace,
  changedCampaign,
  enterCampaign,
  type OnCampaign,
  onCampaign,
  refuseClosed,
  refuseNotGm,
} from "./commands.ts";
import {
  activeMembers,
  type CampaignRecord,
  type OpenCampaign,
  openCampaign,
  saveCampaign,
} from "./records.ts";

// Who plays a character of a campaign, and bringing one's own.

type OnCharacter = OnCampaign & {
  readonly characterId: string;
  readonly expectedCharacterRevision: number;
};
type Placed = CharacterRecord & { readonly placement: Placement };
type WithCharacter = OpenCampaign & { readonly character: Placed; readonly designated: ReadonlySet<string> };
type Result = { readonly characterId: string };

/** The campaign alone, and one of its characters with whom it is offered to. */
async function openPlaced(
  tx: PoolClient,
  principal: Principal,
  { campaignId, characterId }: OnCharacter,
): Promise<WithCharacter | undefined> {
  const open = await openCampaign(tx, principal, campaignId, "alone");
  const character = open && (await holdCharacter(tx, characterId));
  if (open === undefined || character?.placement?.campaignId !== open.campaign.campaignId) return undefined;
  const { rows } = await tx.query<{ user_id: string }>(
    "SELECT user_id FROM character_designations WHERE character_id = $1",
    [character.characterId],
  );
  return { ...open, character: character as Placed, designated: new Set(rows.map((row) => row.user_id)) };
}

/** What happened to who plays a character, on the sheet and in the campaign's log. */
function placed(character: CharacterRecord, campaignId: string, kind: string, payload = {}) {
  const event = characterEvent(character, kind, payload);
  const trace = campaignTrace(campaignId, kind, { characterId: character.characterId });
  return { ...event, audit: [...event.audit, ...trace.audit] };
}

const withControllers = (character: Placed, controllers: readonly string[]): Placed => ({
  ...character,
  placement: { ...character.placement, controllers: [...controllers].sort() },
});

export type AssignCharacter = OnCharacter & {
  readonly controllerUserIds: readonly string[];
  readonly designateClaimants?: readonly string[] | undefined;
};
type Assigning = WithCharacter & { readonly members: ReadonlySet<string> };
type Assigned = {
  readonly campaign: CampaignRecord;
  readonly character: Placed;
  readonly offeredTo: readonly string[];
  readonly offeredBy: string;
};

const assignFeature: Feature<AssignCharacter, Assigning, Assigned, Result> = {
  ...onCampaign,
  kind: "campaign.assign_character",
  async load(tx, command, principal) {
    const open = await openPlaced(tx, principal, command);
    if (open === undefined) return undefined;
    const people = [...command.controllerUserIds, ...(command.designateClaimants ?? [])];
    return { ...open, members: new Set((await activeMembers(tx, open.campaign.campaignId, people)).keys()) };
  },
  decide(open, command, { principal, now }) {
    const { campaign, character, designated, members } = open;
    const refused = refuseNotGm(open) ?? refuseClosed(open);
    if (refused !== undefined) return refused;
    if (character.revision !== command.expectedCharacterRevision) return staleRevision(character.revision);
    const controllers = command.controllerUserIds.map((id) => id.toLowerCase());
    const offeredTo = (command.designateClaimants ?? []).map((id) => id.toLowerCase());
    const { returnOwnerId } = character.placement;
    if (returnOwnerId !== null && !controllers.includes(returnOwnerId)) {
      return reject("bad_request", "Whoever brought the character keeps control of it.");
    }
    if ([...controllers, ...offeredTo].some((id) => !members.has(id))) return notMembers;
    if (offeredTo.some((id) => controllers.includes(id))) {
      return reject("bad_request", "The character is not offered to someone who controls it already.");
    }
    if (offeredTo.some((id) => designated.has(id))) {
      return reject("conflict", "The character is offered to this member already.");
    }
    const next = withControllers(character, controllers);
    const changed = changedCampaign(campaign, now, "access");
    return {
      ok: true,
      change: {
        campaign: changed,
        character: next,
        offeredTo,
        offeredBy: principal.userId,
      },
      result: { characterId: next.characterId },
      ...placed(next, campaign.campaignId, "character_controllers_assigned", {
        controllers,
        designations: offeredTo,
      }),
      announce: [
        campaignChanged(changed),
        ...characterChanged(next, { before: character, offeredTo: [...designated, ...offeredTo] }),
      ],
    };
  },
  async save(tx, { campaign, character }, next) {
    await saveCharacter(tx, character, next.character);
    await tx.query(
      `INSERT INTO character_designations (character_id, user_id, designated_by)
       SELECT $1, unnest($2::uuid[]), $3`,
      [character.characterId, next.offeredTo, next.offeredBy],
    );
    await saveCampaign(tx, campaign, next.campaign);
  },
};

export const assignCharacter = async (
  services: CharacterServices,
  principal: Principal,
  command: AssignCharacter,
  meta: CommandMeta,
): Promise<CommandResult<CharacterSheet>> =>
  placedSheet(
    services,
    principal,
    await runCommand(services.kernel, assignFeature, principal, command, meta),
  );

type Claimed = { readonly campaign: CampaignRecord; readonly character: Placed; readonly by: string };

/** Taking an offer uses it up, so a retry is not checked against it but reads the sheet as the person may then. */
const claimFeature: Feature<OnCharacter, WithCharacter, Claimed, Result> = {
  kind: "campaign.claim_character",
  scope: onCampaign.scope,
  revision: onCampaign.revision,
  load: (tx, command, principal) => openPlaced(tx, principal, command),
  canAccess: (principal, { designated }) => designated.has(principal.userId),
  decide(open, { expectedCharacterRevision }, { principal, now }) {
    const { campaign, character } = open;
    const refused = refuseClosed(open);
    if (refused !== undefined) return refused;
    if (character.lifecycle === "archived") {
      return reject("conflict", "The character is archived. A GM has to recover it before you can claim it.");
    }
    if (character.revision !== expectedCharacterRevision) return staleRevision(character.revision);
    const { controllers } = character.placement;
    const next = withControllers(character, [...new Set([...controllers, principal.userId])]);
    const changed = changedCampaign(campaign, now, "access");
    return {
      ok: true,
      change: { campaign: changed, character: next, by: principal.userId },
      result: { characterId: next.characterId },
      ...placed(next, campaign.campaignId, "character_claimed"),
      announce: [campaignChanged(changed), ...characterChanged(next, { before: character })],
    };
  },
  async save(tx, { campaign, character }, next) {
    await saveCharacter(tx, character, next.character);
    await tx.query("DELETE FROM character_designations WHERE character_id = $1 AND user_id = $2", [
      character.characterId,
      next.by,
    ]);
    await saveCampaign(tx, campaign, next.campaign);
  },
};

export const claimCharacter = async (
  services: CharacterServices,
  principal: Principal,
  command: OnCharacter,
  meta: CommandMeta,
): Promise<CommandResult<CharacterSheet>> =>
  placedSheet(services, principal, await runCommand(services.kernel, claimFeature, principal, command, meta));

const MAX_EXTENSIONS = 16;

/** The rules of a campaign with what a character brings, or why the two do not go together. */
function mergeRules(campaign: Composition, character: Composition): Composition | Rejection {
  if (campaign.systemVersionId !== character.systemVersionId) {
    return reject(
      "bad_request",
      "The character uses another version of the rules. Move it to the campaign's version first.",
    );
  }
  const versions = new Map(campaign.extensions.map(({ extensionId, versionId }) => [extensionId, versionId]));
  for (const { extensionId, versionId } of character.extensions) {
    if ((versions.get(extensionId) ?? versionId) !== versionId) {
      return reject(
        "conflict",
        "The character uses another version of an extension than the campaign. Move it to the campaign's version first.",
      );
    }
    versions.set(extensionId, versionId);
  }
  if (versions.size > MAX_EXTENSIONS) {
    return reject("bad_request", `A campaign may use at most ${MAX_EXTENSIONS} extensions.`);
  }
  const extensions = [...versions].map(([extensionId, versionId]) => ({ extensionId, versionId }));
  return canonicalComposition({ systemVersionId: campaign.systemVersionId, extensions });
}

export type AdoptCharacter = OnCharacter & { readonly acknowledgedDisclosure: boolean };
type Bringing = {
  readonly request: AdoptCharacter;
  /** The rules that the campaign gets, known to work together. */
  readonly rules: Composition;
};
type Adopting = OpenCampaign & {
  readonly character: CharacterRecord;
  /** The characters that get the rules which this one brings. */
  readonly others: readonly CharacterRecord[];
  readonly room: boolean;
};
type Adopted = {
  readonly campaign: CampaignRecord;
  readonly character: CharacterRecord;
  readonly others: readonly CharacterRecord[];
};

/** Whether this is the person's own character, or one that they already see in a campaign. */
function knows({ seat, campaign }: OpenCampaign, { ownerId, placement }: CharacterRecord, userId: string) {
  if (placement === null) return ownerId === userId;
  return (
    placement.controllers.includes(userId) ||
    (placement.campaignId === campaign.campaignId && isGm(seat.role))
  );
}

/** Why this character cannot come into this campaign, if it cannot. */
function refuseAdoption(open: OpenCampaign, character: CharacterRecord): Rejection | undefined {
  const refused = refuseClosed(open);
  if (refused !== undefined) return refused;
  if (character.placement !== null) return reject("conflict", "The character is in a campaign already.");
  return character.lifecycle === "archived"
    ? reject("conflict", "The character is archived. Recover it first.")
    : undefined;
}

const adoptFeature: Feature<Bringing, Adopting, Adopted, Result> = {
  ...onCampaign,
  kind: "campaign.adopt_character",
  receiptInput: ({ request }) => request,
  async load(tx, { request, rules }, principal) {
    const open = await openCampaign(tx, principal, request.campaignId, "alone");
    if (open === undefined) return undefined;
    const { campaignId, composition } = open.campaign;
    const others = sameComposition(composition, rules)
      ? []
      : await campaignCharacters(tx, campaignId, { lock: true });
    const character = await holdCharacter(tx, request.characterId);
    return character && { ...open, character, others, room: await hasRoom(tx, campaignId) };
  },
  canAccess: (principal, open) =>
    onCampaign.canAccess(principal, open) && knows(open, open.character, principal.userId),
  decide(open, { request, rules }, { principal, now }) {
    const { campaign, character } = open;
    const refused = refuseAdoption(open, character) ?? refuseFull(open.room);
    if (refused !== undefined) return refused;
    if (character.revision !== request.expectedCharacterRevision) return staleRevision(character.revision);
    const merged = mergeRules(campaign.composition, character.composition);
    if ("ok" in merged) return merged;
    // The rules changed after they were put together, and with them a revision.
    if (!sameComposition(merged, rules)) return staleRevision(campaign.revision);
    const { userId } = principal;
    const { campaignId } = campaign;
    const time = now.toISOString();
    const same = sameComposition(character.composition, rules);
    const next: CharacterRecord = {
      ...character,
      ownerId: null,
      placement: { campaignId, returnOwnerId: userId, controllers: [userId] },
      placementGeneration: character.placementGeneration + 1,
      ...(!same && { composition: rules, previousComposition: null }),
      revision: character.revision + 1,
      updatedAt: time,
    };
    const others = open.others.map((other) => ({
      ...other,
      composition: rules,
      previousComposition: other.composition,
      revision: other.revision + 1,
      updatedAt: time,
    }));
    const had = new Set(campaign.composition.extensions.map(({ extensionId }) => extensionId));
    const added = rules.extensions.filter(({ extensionId }) => !had.has(extensionId));
    const events = [
      placed(next, campaignId, "character_adopted", { returnOwnerId: userId }),
      ...others.map((other) => characterEvent(other, "extensions_changed", { added, removed: [] })),
    ];
    const change = added.length > 0 && { composition: rules, previousComposition: campaign.composition };
    const changed = changedCampaign(campaign, now, "access", change || {});
    return {
      ok: true,
      change: { campaign: changed, character: next, others },
      result: { characterId: next.characterId },
      activity: [
        ...events.flatMap(({ activity }) => activity),
        ...added.map(() => ({ kind: "extension_added", campaignId })),
      ],
      audit: events.flatMap(({ audit }) => audit),
      announce: [
        campaignChanged(changed),
        ...characterChanged(next, { before: character }),
        ...others.flatMap((other) => characterChanged(other)),
      ],
    };
  },
  async save(tx, { campaign, character, others }, next) {
    await saveCharacter(tx, character, next.character);
    for (const [index, other] of next.others.entries()) {
      await saveCharacter(tx, others[index] as CharacterRecord, other);
    }
    await saveCampaign(tx, campaign, next.campaign);
  },
};

/** Puts the rules of a campaign and of a character together, and tries whether they work. */
async function planAdoption(
  services: CharacterServices,
  open: OpenCampaign,
  character: CharacterRecord,
): Promise<{ ok: true; rules: Composition } | { ok: false; refusal: Rejection }> {
  const { composition } = open.campaign;
  const refused = refuseAdoption(open, character);
  if (refused !== undefined) return { ok: false, refusal: refused };
  const rules = mergeRules(composition, character.composition);
  if ("ok" in rules) return { ok: false, refusal: rules };
  if (!sameComposition(rules, composition)) {
    const loaded = await services.packages.loadEffective(rules.systemVersionId, rules.extensions);
    if (!loaded.ok) {
      const message = `The character's extensions do not fit this campaign: ${loaded.error.message}`;
      return { ok: false, refusal: reject("bad_request", message) };
    }
  }
  return { ok: true, rules };
}

/** Brings a person's own character into a campaign. The campaign takes on the extensions it uses. */
export async function adoptCharacter(
  services: CharacterServices,
  principal: Principal,
  request: AdoptCharacter,
  meta: CommandMeta,
): Promise<CommandResult<CharacterSheet>> {
  if (!request.acknowledgedDisclosure) {
    return failure("bad_request", "Confirm that the GMs may read and change the character while it is here.");
  }
  const entered = await enterCampaign(services.pool, principal, request.campaignId);
  if (!entered.ok) return entered;
  const replayed = await findReplay<Result>(services, adoptFeature, principal, request, meta);
  if (replayed !== undefined) return placedSheet(services, principal, replayed);
  const character = await findKnown(services.pool, entered.result, principal, request.characterId);
  if (character === undefined) return failure("not_found", "Not found.");
  const planned = await planAdoption(services, entered.result, character);
  if (!planned.ok) return failure(planned.refusal.code, planned.refusal.message);
  const command = { request, rules: planned.rules };
  const outcome = await runCommand(services.kernel, adoptFeature, principal, command, meta);
  return placedSheet(services, principal, outcome);
}

async function findKnown(
  tx: Queryable,
  open: OpenCampaign,
  { userId }: Principal,
  characterId: string,
): Promise<CharacterRecord | undefined> {
  const character = await findCharacter(tx, userId, characterId);
  return character && knows(open, character, userId) ? character : undefined;
}
