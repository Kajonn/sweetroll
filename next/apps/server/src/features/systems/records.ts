import type { Access, Lifecycle } from "@sweetroll/contracts";
import type { ExtensionDocumentV1, SystemDocumentV1 } from "@sweetroll/rules/package";
import type { Queryable } from "../../platform/database.ts";
import type { VersionLifecycle } from "../../policy/systems.ts";

// Rows of the system tables as plain JSON values, so that a record can go
// into an answer or a stored result as it is.

export type SystemKind = "system" | "extension";

export type SystemRecord = {
  readonly systemId: string;
  readonly kind: SystemKind;
  readonly baseSystemId: string | null;
  readonly ownerId: string | null;
  readonly name: string;
  readonly access: Access;
  readonly lifecycle: Lifecycle;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type DraftDocument = SystemDocumentV1 | ExtensionDocumentV1;

export type DraftState = {
  readonly revision: number;
  readonly sourceChecksum: string;
  /** For an extension: the version of its base system that the draft is checked against. */
  readonly baseVersionId: string | null;
  readonly updatedAt: string;
};
export type DraftRecord = DraftState & { readonly document: DraftDocument };

/** A published version without its package, which the package loaders give. */
export type VersionRecord = {
  readonly versionId: string;
  readonly systemId: string;
  readonly semanticVersion: string;
  readonly checksum: string;
  readonly releaseNotes: string;
  readonly lifecycle: VersionLifecycle;
  readonly baseVersionId: string | null;
  readonly createdAt: string;
};

type SystemRow = {
  id: string;
  kind: SystemKind;
  base_system_id: string | null;
  owner_id: string | null;
  name: string;
  access: Access;
  lifecycle: Lifecycle;
  created_at: Date;
  updated_at: Date;
};

type VersionRow = {
  id: string;
  system_id: string;
  semantic_version: string;
  checksum: string;
  release_notes: string;
  lifecycle: VersionLifecycle;
  base_version_id: string | null;
  created_at: Date;
};

const VERSION_COLUMNS =
  "v.id, v.system_id, v.semantic_version, v.checksum, v.release_notes, v.lifecycle, v.base_version_id, v.created_at";

const toSystem = (row: SystemRow): SystemRecord => ({
  systemId: row.id,
  kind: row.kind,
  baseSystemId: row.base_system_id,
  ownerId: row.owner_id,
  name: row.name,
  access: row.access,
  lifecycle: row.lifecycle,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});

const toVersion = (row: VersionRow): VersionRecord => ({
  versionId: row.id,
  systemId: row.system_id,
  semanticVersion: row.semantic_version,
  checksum: row.checksum,
  releaseNotes: row.release_notes,
  lifecycle: row.lifecycle,
  baseVersionId: row.base_version_id,
  createdAt: row.created_at.toISOString(),
});

/** `lock` holds the row until the transaction ends; every change to a system or its draft takes it. */
export async function findSystem(
  tx: Queryable,
  systemId: string,
  options: { lock?: boolean } = {},
): Promise<SystemRecord | undefined> {
  const { rows } = await tx.query<SystemRow>(
    `SELECT * FROM systems WHERE id = $1${options.lock === true ? " FOR UPDATE" : ""}`,
    [systemId],
  );
  return rows[0] && toSystem(rows[0]);
}

export async function insertSystem(tx: Queryable, system: SystemRecord): Promise<void> {
  await tx.query(
    `INSERT INTO systems (id, kind, base_system_id, owner_id, name, access, lifecycle, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      system.systemId,
      system.kind,
      system.baseSystemId,
      system.ownerId,
      system.name,
      system.access,
      system.lifecycle,
      system.createdAt,
      system.updatedAt,
    ],
  );
}

/** Writes what can change about a system. */
export async function updateSystem(tx: Queryable, system: SystemRecord): Promise<void> {
  await tx.query("UPDATE systems SET name = $2, access = $3, lifecycle = $4, updated_at = $5 WHERE id = $1", [
    system.systemId,
    system.name,
    system.access,
    system.lifecycle,
    system.updatedAt,
  ]);
}

export async function findDraft(tx: Queryable, systemId: string): Promise<DraftRecord | undefined> {
  const { rows } = await tx.query<{
    revision: number;
    document: DraftDocument;
    source_checksum: string;
    base_version_id: string | null;
    updated_at: Date;
  }>("SELECT * FROM system_drafts WHERE system_id = $1", [systemId]);
  const row = rows[0];
  return (
    row && {
      revision: row.revision,
      document: row.document,
      sourceChecksum: row.source_checksum,
      baseVersionId: row.base_version_id,
      updatedAt: row.updated_at.toISOString(),
    }
  );
}

/** Writes the one draft of a system: its first, or the next revision. */
export async function writeDraft(tx: Queryable, systemId: string, draft: DraftRecord): Promise<void> {
  await tx.query(
    `INSERT INTO system_drafts (system_id, revision, document, source_checksum, base_version_id, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (system_id) DO UPDATE SET revision = EXCLUDED.revision, document = EXCLUDED.document,
       source_checksum = EXCLUDED.source_checksum, base_version_id = EXCLUDED.base_version_id,
       updated_at = EXCLUDED.updated_at`,
    [
      systemId,
      draft.revision,
      JSON.stringify(draft.document),
      draft.sourceChecksum,
      draft.baseVersionId,
      draft.updatedAt,
    ],
  );
}

/** Newest first. */
export async function listVersions(tx: Queryable, systemId: string): Promise<VersionRecord[]> {
  const { rows } = await tx.query<VersionRow>(
    `SELECT ${VERSION_COLUMNS} FROM system_versions v WHERE v.system_id = $1
     ORDER BY v.created_at DESC, v.id DESC`,
    [systemId],
  );
  return rows.map(toVersion);
}

export type VersionOfSystem = { readonly version: VersionRecord; readonly system: SystemRecord };

export async function findVersion(tx: Queryable, versionId: string): Promise<VersionOfSystem | undefined> {
  const { rows } = await tx.query<VersionRow>(
    `SELECT ${VERSION_COLUMNS} FROM system_versions v WHERE v.id = $1`,
    [versionId],
  );
  if (rows[0] === undefined) return undefined;
  const version = toVersion(rows[0]);
  const system = await findSystem(tx, version.systemId);
  return system && { version, system };
}

export type Page = { readonly limit: number; readonly cursor?: string | undefined };

/** Reads one more row than asked for, to know whether another page follows. */
function pageOf(rows: SystemRow[], page: Page): { systems: SystemRecord[]; nextCursor: string | null } {
  const systems = rows.slice(0, page.limit).map(toSystem);
  return { systems, nextCursor: rows.length > page.limit ? (systems.at(-1)?.systemId ?? null) : null };
}

/**
 * The rows of a list, newest first, after the one that the cursor names. The
 * cursor has to be in the list itself, so that it tells nothing about others.
 */
const listQuery = (listed: string) => `
  WITH listed AS NOT MATERIALIZED (SELECT * FROM systems WHERE ${listed})
  SELECT * FROM listed
  WHERE $2::uuid IS NULL OR (created_at, id) < (SELECT created_at, id FROM listed WHERE id = $2)
  ORDER BY created_at DESC, id DESC LIMIT $3`;

/** The person's own systems, newest first. */
export async function listOwnSystems(tx: Queryable, ownerId: string, page: Page) {
  const { rows } = await tx.query<SystemRow>(listQuery("owner_id = $1 AND kind = 'system'"), [
    ownerId,
    page.cursor ?? null,
    page.limit + 1,
  ]);
  return pageOf(rows, page);
}

/** The person's own extensions of a system and the public ones, newest first. */
export async function listExtensionsOf(tx: Queryable, baseSystemId: string, userId: string, page: Page) {
  const { rows } = await tx.query<SystemRow>(
    listQuery("base_system_id = $1 AND (owner_id = $4 OR (access = 'public' AND lifecycle = 'active'))"),
    [baseSystemId, page.cursor ?? null, page.limit + 1, userId],
  );
  return pageOf(rows, page);
}

/** The newest version of each system that is not deprecated. */
export async function latestVersions(
  tx: Queryable,
  systemIds: readonly string[],
): Promise<Map<string, VersionRecord>> {
  const { rows } = await tx.query<VersionRow>(
    `SELECT DISTINCT ON (v.system_id) ${VERSION_COLUMNS} FROM system_versions v
     WHERE v.system_id = ANY($1) AND v.lifecycle = 'published'
     ORDER BY v.system_id, v.created_at DESC, v.id DESC`,
    [systemIds],
  );
  return new Map(rows.map((row) => [row.system_id, toVersion(row)]));
}
