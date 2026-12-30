import type { PoolClient } from "pg";
import type { Queryable } from "../platform/database.ts";
import type { ImageMediaType } from "../platform/images.ts";

// One way to store and release images. An asset is owned by the user who
// uploaded it and counts against that user's quota. Holders reference assets
// through named slots. A command that drops an asset releases it after its
// commit; the sweep removes whatever nothing has referenced for a while, which
// also covers uploads whose attaching command never arrived.

export type NewAsset = {
  readonly ownerId: string;
  readonly mediaType: ImageMediaType;
  readonly sizeBytes: number;
  readonly thumbnailBytes: number;
  readonly width: number;
  readonly height: number;
  readonly sha256: string;
  readonly storageKey: string;
};

export type Asset = NewAsset & { readonly id: string; readonly createdAt: Date };

export type AssetQuota = { readonly maxBytes: number; readonly maxCount: number };

export const DEFAULT_ASSET_QUOTA: AssetQuota = { maxBytes: 100 * 1024 * 1024, maxCount: 256 };

/** How long an unreferenced asset is kept, so an upload can be attached by a later command. */
export const ASSET_GRACE_MS = 24 * 60 * 60 * 1000;

export type AssetHolder = { readonly holderType: string; readonly holderId: string };
export type AssetSlot = AssetHolder & { readonly slot: string };

export type AssetUsage = { readonly bytes: number; readonly count: number };

type AssetRow = {
  id: string;
  owner_id: string;
  media_type: ImageMediaType;
  size_bytes: number;
  thumbnail_bytes: number;
  width: number;
  height: number;
  sha256: string;
  storage_key: string;
  created_at: Date;
};

function toAsset(row: AssetRow): Asset {
  return {
    id: row.id,
    ownerId: row.owner_id,
    mediaType: row.media_type,
    sizeBytes: row.size_bytes,
    thumbnailBytes: row.thumbnail_bytes,
    width: row.width,
    height: row.height,
    sha256: row.sha256,
    storageKey: row.storage_key,
    createdAt: row.created_at,
  };
}

export async function assetUsage(tx: PoolClient, ownerId: string): Promise<AssetUsage> {
  const { rows } = await tx.query<{ bytes: string; count: string }>(
    "SELECT coalesce(sum(size_bytes + thumbnail_bytes), 0) AS bytes, count(*) AS count FROM assets WHERE owner_id = $1",
    [ownerId],
  );
  const row = rows[0];
  return { bytes: Number(row?.bytes ?? 0), count: Number(row?.count ?? 0) };
}

/**
 * Records a stored upload. Uploads by the same owner are serialized so two
 * concurrent uploads cannot both pass the quota check.
 */
export async function createAsset(
  tx: PoolClient,
  asset: NewAsset,
  quota: AssetQuota = DEFAULT_ASSET_QUOTA,
): Promise<{ ok: true; asset: Asset } | { ok: false; usage: AssetUsage; quota: AssetQuota }> {
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`assets:${asset.ownerId}`]);
  const usage = await assetUsage(tx, asset.ownerId);
  if (
    usage.count + 1 > quota.maxCount ||
    usage.bytes + asset.sizeBytes + asset.thumbnailBytes > quota.maxBytes
  ) {
    return { ok: false, usage, quota };
  }
  const { rows } = await tx.query<AssetRow>(
    `INSERT INTO assets (owner_id, media_type, size_bytes, thumbnail_bytes, width, height, sha256, storage_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [
      asset.ownerId,
      asset.mediaType,
      asset.sizeBytes,
      asset.thumbnailBytes,
      asset.width,
      asset.height,
      asset.sha256,
      asset.storageKey,
    ],
  );
  return { ok: true, asset: toAsset(rows[0] as AssetRow) };
}

export async function findAsset(tx: PoolClient, id: string): Promise<Asset | undefined> {
  const { rows } = await tx.query<AssetRow>("SELECT * FROM assets WHERE id = $1", [id]);
  const row = rows[0];
  return row && toAsset(row);
}

/** Points a slot at an asset and returns the asset it pointed at before, if any. */
export async function setAssetRef(
  tx: PoolClient,
  slot: AssetSlot,
  assetId: string,
): Promise<string | undefined> {
  const { rows } = await tx.query<{ previous: string | null }>(
    `WITH previous AS (
       SELECT asset_id FROM asset_refs
       WHERE holder_type = $1 AND holder_id = $2 AND slot = $3
       FOR UPDATE
     ), upsert AS (
       INSERT INTO asset_refs (holder_type, holder_id, slot, asset_id) VALUES ($1, $2, $3, $4)
       ON CONFLICT (holder_type, holder_id, slot) DO UPDATE SET asset_id = EXCLUDED.asset_id, created_at = now()
     )
     SELECT (SELECT asset_id FROM previous) AS previous`,
    [slot.holderType, slot.holderId, slot.slot, assetId],
  );
  const previous = rows[0]?.previous ?? undefined;
  return previous === assetId ? undefined : previous;
}

/** Clears one slot and returns the asset it pointed at, if any. */
export async function clearAssetRef(tx: PoolClient, slot: AssetSlot): Promise<string | undefined> {
  const { rows } = await tx.query<{ asset_id: string }>(
    "DELETE FROM asset_refs WHERE holder_type = $1 AND holder_id = $2 AND slot = $3 RETURNING asset_id",
    [slot.holderType, slot.holderId, slot.slot],
  );
  return rows[0]?.asset_id;
}

/** Clears every slot of a holder that is being deleted and returns the assets it referred to. */
export function clearHolderRefs(tx: Queryable, holder: AssetHolder): Promise<string[]> {
  return replaceHolderRefs(tx, holder, new Map());
}

/** One holder's assets, by slot. */
export async function holderAssets(tx: Queryable, holder: AssetHolder): Promise<Map<string, Asset>> {
  const { rows } = await tx.query<AssetRow & { slot: string }>(
    `SELECT r.slot, a.* FROM asset_refs r JOIN assets a ON a.id = r.asset_id
     WHERE r.holder_type = $1 AND r.holder_id = $2`,
    [holder.holderType, holder.holderId],
  );
  return new Map(rows.map((row) => [row.slot, toAsset(row)]));
}

/** Those of the assets that this user owns, held in place until the transaction ends. */
export async function lockOwnedAssets(
  tx: Queryable,
  ownerId: string,
  ids: readonly string[],
): Promise<Map<string, Asset>> {
  if (ids.length === 0) return new Map();
  const { rows } = await tx.query<AssetRow>(
    "SELECT * FROM assets WHERE owner_id = $1 AND id = ANY($2) FOR KEY SHARE",
    [ownerId, ids],
  );
  return new Map(rows.map((row) => [row.id, toAsset(row)]));
}

/**
 * Makes `slots` the only slots of a holder and returns the assets that it no
 * longer refers to, so that the caller can release them after the commit.
 */
export async function replaceHolderRefs(
  tx: Queryable,
  holder: AssetHolder,
  slots: ReadonlyMap<string, string>,
): Promise<string[]> {
  const { rows } = await tx.query<{ asset_id: string }>(
    `DELETE FROM asset_refs WHERE holder_type = $1 AND holder_id = $2
       AND NOT EXISTS (SELECT 1 FROM unnest($3::text[], $4::uuid[]) AS kept(slot, asset_id)
                       WHERE kept.slot = asset_refs.slot AND kept.asset_id = asset_refs.asset_id)
     RETURNING asset_id`,
    [holder.holderType, holder.holderId, [...slots.keys()], [...slots.values()]],
  );
  await tx.query(
    `INSERT INTO asset_refs (holder_type, holder_id, slot, asset_id)
     SELECT $1, $2, slot, asset_id FROM unnest($3::text[], $4::uuid[]) AS added(slot, asset_id)
     ON CONFLICT (holder_type, holder_id, slot) DO NOTHING`,
    [holder.holderType, holder.holderId, [...slots.keys()], [...slots.values()]],
  );
  return rows.map((row) => row.asset_id);
}

/**
 * Deletes those of the assets that nothing refers to and returns their
 * storage keys, so the caller can delete the stored bytes after commit. An
 * asset that a command is attaching right now is locked by it and skipped.
 */
export async function releaseAssets(tx: PoolClient, ids: readonly string[]): Promise<string[]> {
  const { rows } = await tx.query<{ storage_key: string }>(
    `DELETE FROM assets WHERE id IN (
       SELECT a.id FROM assets a
       WHERE a.id = ANY($1) AND NOT EXISTS (SELECT 1 FROM asset_refs r WHERE r.asset_id = a.id)
       FOR UPDATE SKIP LOCKED
     )
     RETURNING storage_key`,
    [ids],
  );
  return rows.map((row) => row.storage_key);
}

/**
 * Deletes up to `limit` assets that have no references and were created
 * before `cutoff`, and returns their storage keys so the caller can delete
 * the stored bytes after commit. An asset being attached right now is
 * locked by that command and skipped; if a reference commits during the
 * sweep, the foreign key stops the delete and the next sweep sees it.
 */
export async function sweepAssets(tx: PoolClient, cutoff: Date, limit = 100): Promise<string[]> {
  const { rows } = await tx.query<{ storage_key: string }>(
    `DELETE FROM assets WHERE id IN (
       SELECT a.id FROM assets a
       WHERE a.created_at < $1
         AND NOT EXISTS (SELECT 1 FROM asset_refs r WHERE r.asset_id = a.id)
       ORDER BY a.created_at
       LIMIT $2
       FOR UPDATE SKIP LOCKED
     )
     RETURNING storage_key`,
    [cutoff, limit],
  );
  return rows.map((row) => row.storage_key);
}
