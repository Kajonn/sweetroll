import type { Composition, ImageState, Lifecycle } from "@sweetroll/contracts";
import type { CharacterStateV1 } from "@sweetroll/rules/documents";
import { type AssetHolder, replaceHolderRefs } from "../../kernel/assets.ts";
import type { Queryable } from "../../platform/database.ts";

// Rows of the character tables as plain JSON values.

/**
 * The portrait and the pictures given to entries. An entry that is not listed
 * shows the picture its template had when it was added.
 */
export type CharacterArt = {
  readonly portrait: ImageState;
  readonly entries: Readonly<Record<string, ImageState>>;
};

export type CharacterRecord = {
  readonly characterId: string;
  readonly ownerId: string;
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

export const NO_ART: CharacterArt = { portrait: { revision: 0, image: null }, entries: {} };

type CharacterRow = {
  id: string;
  owner_id: string;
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

const toCharacter = (row: CharacterRow): CharacterRecord => ({
  characterId: row.id,
  ownerId: row.owner_id,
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

/** `lock` holds the row until the transaction ends; every change to a character takes it. */
export async function findCharacter(
  tx: Queryable,
  characterId: string,
  options: { lock?: boolean } = {},
): Promise<CharacterRecord | undefined> {
  const { rows } = await tx.query<CharacterRow>(
    `SELECT * FROM characters WHERE id = $1${options.lock === true ? " FOR UPDATE" : ""}`,
    [characterId],
  );
  return rows[0] && toCharacter(rows[0]);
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
];

export async function insertCharacter(tx: Queryable, character: CharacterRecord): Promise<void> {
  await tx.query(
    `INSERT INTO characters (id, owner_id, name, system_version_id, extensions, previous_composition,
                             entity_id, state, art, revision, lifecycle, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    columns(character),
  );
  await writeVersions(tx, character);
  if (character.art !== NO_ART) await attachArt(tx, character);
}

async function updateCharacter(tx: Queryable, character: CharacterRecord): Promise<void> {
  await tx.query(
    `UPDATE characters SET owner_id = $2, name = $3, system_version_id = $4, extensions = $5,
       previous_composition = $6, entity_id = $7, state = $8, art = $9, revision = $10, lifecycle = $11,
       created_at = $12, updated_at = $13
     WHERE id = $1`,
    columns(character),
  );
}

/**
 * Records every version that the character's rules name, now or before the last
 * change, so that none of them can be deleted.
 */
async function writeVersions(tx: Queryable, character: CharacterRecord): Promise<void> {
  const { composition, previousComposition } = character;
  const versions = [composition, ...(previousComposition ? [previousComposition] : [])].flatMap(
    ({ systemVersionId, extensions }) => [systemVersionId, ...extensions.map(({ versionId }) => versionId)],
  );
  await tx.query("DELETE FROM character_versions WHERE character_id = $1 AND version_id <> ALL($2)", [
    character.characterId,
    versions,
  ]);
  await tx.query(
    `INSERT INTO character_versions (character_id, version_id) SELECT DISTINCT $1::uuid, unnest($2::uuid[])
     ON CONFLICT DO NOTHING`,
    [character.characterId, versions],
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
  return after.art === before.art ? [] : attachArt(tx, after);
}

/** What a list shows of a character. */
export type CharacterListing = Pick<
  CharacterRecord,
  "characterId" | "name" | "entityDefinitionId" | "revision" | "lifecycle" | "updatedAt"
> & { readonly systemVersionId: string };

export type After = { readonly limit: number; readonly after?: readonly string[] | undefined };

/** The rows of one page, and the sort values of its last one when another page follows. */
export function pageOf<Row, Item>(
  rows: readonly Row[],
  limit: number,
  toItem: (row: Row) => Item,
  position: (row: Row) => string[],
): { items: Item[]; last: string[] | null } {
  const shown = rows.slice(0, limit);
  const end = shown.at(-1);
  return { items: shown.map(toItem), last: rows.length > limit && end !== undefined ? position(end) : null };
}

/** The person's characters, the last changed first. */
export async function listOwnCharacters(tx: Queryable, ownerId: string, { limit, after }: After) {
  type Row = Omit<CharacterRow, "extensions" | "previous_composition" | "state" | "art">;
  const { rows } = await tx.query<Row>(
    `SELECT id, owner_id, name, system_version_id, entity_id, revision, lifecycle, created_at, updated_at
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
