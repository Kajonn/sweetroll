import type { Composition, ImageState, Lifecycle, MemberRole } from "@sweetroll/contracts";
import type { CharacterStateV1 } from "@sweetroll/rules/documents";
import { type AssetHolder, replaceHolderRefs } from "../../kernel/assets.ts";
import type { Queryable } from "../../platform/database.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import { isGm } from "../../policy/campaigns.ts";
import type { CharacterSeat } from "../../policy/characters.ts";
import { writeVersionUses } from "../systems/version-uses.ts";

// Rows of the character tables as plain JSON values.

/**
 * The portrait and the pictures given to entries. An entry that is not listed
 * shows the picture its template had when it was added.
 */
export type CharacterArt = {
  readonly portrait: ImageState;
  readonly entries: Readonly<Record<string, ImageState>>;
};

/** Where a character is that belongs to a campaign. */
export type Placement = {
  readonly campaignId: string;
  /** Who brought it, and gets it back when they leave; null when it was made in the campaign. */
  readonly returnOwnerId: string | null;
  /** The members who play it. */
  readonly controllers: readonly string[];
};

export type CharacterRecord = {
  readonly characterId: string;
  /** Null in a campaign. */
  readonly ownerId: string | null;
  /** Null at home. */
  readonly placement: Placement | null;
  /** Rises every time the character goes into a campaign or out of one. */
  readonly placementGeneration: number;
  readonly name: string;
  readonly entityDefinitionId: string;
  /** The rules the character is built on, with the extensions in a fixed order. */
  readonly composition: Composition;
  /** The rules before the last change of rules; null when there is no way back. */
  readonly previousComposition: Composition | null;
  readonly state: CharacterStateV1;
  readonly art: CharacterArt;
  readonly revision: number;
  readonly lifecycle: Lifecycle;
  readonly createdAt: string;
  readonly updatedAt: string;
};

/** A character as one person finds it, with what they are in its campaign. */
export type FoundCharacter = CharacterRecord & { readonly seat: CharacterSeat | null };

export const NO_ART: CharacterArt = { portrait: { revision: 0, image: null }, entries: {} };

type CharacterRow = {
  id: string;
  owner_id: string | null;
  campaign_id: string | null;
  return_owner_id: string | null;
  placement_generation: number;
  name: string;
  entity_id: string;
  system_version_id: string;
  extensions: Composition["extensions"];
  previous_composition: Composition | null;
  state: CharacterStateV1;
  art: CharacterArt;
  revision: number;
  lifecycle: Lifecycle;
  created_at: Date;
  updated_at: Date;
};

type FoundRow = CharacterRow & {
  controllers: string[];
  campaign_status: Lifecycle | null;
  role: MemberRole | null;
};

const toCharacter = (row: CharacterRow & { controllers: string[] }): CharacterRecord => ({
  characterId: row.id,
  ownerId: row.owner_id,
  placement:
    row.campaign_id === null
      ? null
      : { campaignId: row.campaign_id, returnOwnerId: row.return_owner_id, controllers: row.controllers },
  placementGeneration: row.placement_generation,
  name: row.name,
  entityDefinitionId: row.entity_id,
  composition: { systemVersionId: row.system_version_id, extensions: row.extensions },
  previousComposition: row.previous_composition,
  state: row.state,
  art: row.art,
  revision: row.revision,
  lifecycle: row.lifecycle,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

/** Selects who plays the character `ch`. */
const CONTROLLERS =
  "ARRAY(SELECT k.user_id FROM character_controllers k WHERE k.character_id = ch.id ORDER BY k.user_id)";

/**
 * The character as this person finds it. `lock` holds it until the transaction
 * ends, and its campaign from any change of who may do what. Every change to a
 * character takes these locks, in this order.
 */
export async function findCharacter(
  tx: Queryable,
  userId: string,
  characterId: string,
  options: { lock?: boolean } = {},
): Promise<FoundCharacter | undefined> {
  const lock = options.lock === true;
  const read = async () => {
    const { rows } = await tx.query<FoundRow>(
      `SELECT ch.*, ${CONTROLLERS} AS controllers, c.status AS campaign_status, m.role
       FROM characters ch
         LEFT JOIN campaigns c ON c.id = ch.campaign_id
         LEFT JOIN campaign_members m
           ON m.campaign_id = ch.campaign_id AND m.user_id = $2 AND m.status = 'active'
       WHERE ch.id = $1${lock ? " FOR UPDATE OF ch" : ""}`,
      [characterId, userId],
    );
    return rows[0];
  };
  const held = lock ? await holdCampaignOf(tx, characterId) : undefined;
  let row = await read();
  // It went in or out of a campaign while this waited for it, so what was read
  // about the campaign is about the wrong one. It has a new revision as well,
  // which nobody who asked before can name.
  if (lock && row !== undefined && row.campaign_id !== held) row = await read();
  if (row === undefined) return undefined;
  const { campaign_status: campaign, role, controllers } = row;
  return {
    ...toCharacter(row),
    seat: campaign && { campaign, role, controls: controllers.includes(userId) },
  };
}

/**
 * Characters of a campaign, in the order in which they are locked. Whoever
 * locks them has the campaign alone.
 */
export async function campaignCharacters(
  tx: Queryable,
  campaignId: string,
  { broughtBy, lock = false }: { readonly broughtBy?: string; readonly lock?: boolean } = {},
): Promise<CharacterRecord[]> {
  const { rows } = await tx.query<CharacterRow & { controllers: string[] }>(
    `SELECT ch.*, ${CONTROLLERS} AS controllers FROM characters ch
     WHERE ch.campaign_id = $1 AND ($2::uuid IS NULL OR ch.return_owner_id = $2)
     ORDER BY ch.id ${lock ? "FOR UPDATE OF ch" : ""}`,
    [campaignId, broughtBy ?? null],
  );
  return rows.map(toCharacter);
}

/**
 * The characters of a campaign that are not archived, the oldest first, as
 * one member finds them: every one for a GM, for a player those they control.
 */
export async function seatedCharacters(
  tx: Queryable,
  {
    campaignId,
    campaign,
    role,
    userId,
  }: Pick<CharacterSeat, "campaign"> & {
    readonly campaignId: string;
    readonly role: MemberRole;
    readonly userId: string;
  },
  { limit, after }: After,
) {
  const { rows } = await tx.query<CharacterRow & { controllers: string[] }>(
    `SELECT * FROM (
       SELECT ch.*, ${CONTROLLERS} AS controllers FROM characters ch
       WHERE ch.campaign_id = $1 AND ch.lifecycle = 'active') AS seated
     WHERE ($2 OR $3::uuid = ANY(controllers))
       AND ($4::timestamptz IS NULL OR (created_at, id) > ($4, $5::uuid))
     ORDER BY created_at, id LIMIT $6`,
    [campaignId, isGm(role), userId, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
  );
  return pageOf(
    rows,
    limit,
    (row): FoundCharacter => ({
      ...toCharacter(row),
      seat: { campaign, role, controls: row.controllers.includes(userId) },
    }),
    (row) => [row.created_at.toISOString(), row.id],
  );
}

/** One character by its ID alone, held until the transaction ends. Its campaign is not. */
export async function holdCharacter(
  tx: Queryable,
  characterId: string,
): Promise<CharacterRecord | undefined> {
  const { rows } = await tx.query<CharacterRow & { controllers: string[] }>(
    `SELECT ch.*, ${CONTROLLERS} AS controllers FROM characters ch WHERE ch.id = $1 FOR UPDATE OF ch`,
    [characterId],
  );
  return rows[0] && toCharacter(rows[0]);
}

/** Holds the campaign that a character is in, and says which it is. */
async function holdCampaignOf(tx: Queryable, characterId: string): Promise<string | null> {
  const { rows } = await tx.query<{ id: string }>(
    "SELECT id FROM campaigns WHERE id = (SELECT campaign_id FROM characters WHERE id = $1) FOR SHARE",
    [characterId],
  );
  return rows[0]?.id ?? null;
}

const columns = (character: CharacterRecord) => [
  character.characterId,
  character.ownerId,
  character.name,
  character.composition.systemVersionId,
  JSON.stringify(character.composition.extensions),
  character.previousComposition && JSON.stringify(character.previousComposition),
  character.entityDefinitionId,
  JSON.stringify(character.state),
  JSON.stringify(character.art),
  character.revision,
  character.lifecycle,
  character.createdAt,
  character.updatedAt,
  character.placement?.campaignId ?? null,
  character.placement?.returnOwnerId ?? null,
  character.placementGeneration,
];

export async function insertCharacter(tx: Queryable, character: CharacterRecord): Promise<void> {
  await tx.query(
    `INSERT INTO characters (id, owner_id, name, system_version_id, extensions, previous_composition,
                             entity_id, state, art, revision, lifecycle, created_at, updated_at,
                             campaign_id, return_owner_id, placement_generation)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
    columns(character),
  );
  await writeVersions(tx, character);
  if (character.placement !== null) await writeControllers(tx, character);
  if (character.art !== NO_ART) await attachArt(tx, character);
}

async function updateCharacter(tx: Queryable, character: CharacterRecord): Promise<void> {
  await tx.query(
    `UPDATE characters SET owner_id = $2, name = $3, system_version_id = $4, extensions = $5,
       previous_composition = $6, entity_id = $7, state = $8, art = $9, revision = $10, lifecycle = $11,
       created_at = $12, updated_at = $13, campaign_id = $14, return_owner_id = $15,
       placement_generation = $16
     WHERE id = $1`,
    columns(character),
  );
}

const writeVersions = (tx: Queryable, character: CharacterRecord): Promise<void> =>
  writeVersionUses(tx, "character", character.characterId, [
    character.composition,
    character.previousComposition,
  ]);

/** Makes the controllers in the record the only ones. */
async function writeControllers(tx: Queryable, { characterId, placement }: CharacterRecord): Promise<void> {
  const controllers = placement?.controllers ?? [];
  await tx.query("DELETE FROM character_controllers WHERE character_id = $1 AND user_id <> ALL($2)", [
    characterId,
    controllers,
  ]);
  await tx.query(
    `INSERT INTO character_controllers (character_id, user_id) SELECT $1, unnest($2::uuid[])
     ON CONFLICT DO NOTHING`,
    [characterId, controllers],
  );
}

const holderOf = (characterId: string): AssetHolder => ({ holderType: "character", holderId: characterId });
export const PORTRAIT = "portrait";
export const entrySlot = (entryId: string) => `entry:${entryId}`;

/** Points the character at exactly the images its art names; returns the ones it let go. */
export function attachArt(tx: Queryable, { characterId, art }: CharacterRecord): Promise<string[]> {
  const shown: [string, ImageState][] = [
    [PORTRAIT, art.portrait],
    ...Object.entries(art.entries).map(([id, state]): [string, ImageState] => [entrySlot(id), state]),
  ];
  const slots = shown.flatMap(([slot, { image }]): [string, string][] =>
    image ? [[slot, image.fileId]] : [],
  );
  return replaceHolderRefs(tx, holderOf(characterId), new Map(slots));
}

/**
 * Writes a changed character with everything that hangs on it. Returns the
 * images it let go, for the caller to release after the commit.
 */
export async function saveCharacter(
  tx: Queryable,
  before: CharacterRecord,
  after: CharacterRecord,
): Promise<string[]> {
  await updateCharacter(tx, after);
  if (after.composition !== before.composition || after.previousComposition !== before.previousComposition) {
    await writeVersions(tx, after);
  }
  if (after.placement?.controllers !== before.placement?.controllers) await writeControllers(tx, after);
  return after.art === before.art ? [] : attachArt(tx, after);
}

/** What a list shows of a character. */
export type CharacterListing = Pick<
  CharacterRecord,
  "characterId" | "name" | "entityDefinitionId" | "revision" | "lifecycle" | "updatedAt"
> & { readonly systemVersionId: string };

/** The person's own characters, the last changed first. Those in a campaign are not among them. */
export async function listOwnCharacters(tx: Queryable, ownerId: string, { limit, after }: After) {
  type Row = Pick<
    CharacterRow,
    "id" | "name" | "system_version_id" | "entity_id" | "revision" | "lifecycle" | "updated_at"
  >;
  const { rows } = await tx.query<Row>(
    `SELECT id, name, system_version_id, entity_id, revision, lifecycle, updated_at
     FROM characters
     WHERE owner_id = $1 AND ($2::timestamptz IS NULL OR (updated_at, id) < ($2, $3::uuid))
     ORDER BY updated_at DESC, id DESC LIMIT $4`,
    [ownerId, after?.[0] ?? null, after?.[1] ?? null, limit + 1],
  );
  return pageOf(
    rows,
    limit,
    (row): CharacterListing => ({
      characterId: row.id,
      name: row.name,
      systemVersionId: row.system_version_id,
      entityDefinitionId: row.entity_id,
      revision: row.revision,
      lifecycle: row.lifecycle,
      updatedAt: row.updated_at.toISOString(),
    }),
    (row) => [row.updated_at.toISOString(), row.id],
  );
}
