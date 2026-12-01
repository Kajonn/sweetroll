/** Private byte/metadata mechanics. Each caller must authorize its own parent. */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PoolClient } from "pg";
import { deleteUnreferencedAsset, removeAssetFiles, resolveMediaRoot } from "./image-storage.js";
import { ImageProcessingError, processImage, type ImageContentType, type ImageScanner } from "./image-processing.js";
import type { ImageDescriptor } from "./image-attachment.js";

export type ItemImageRecord = { id: string; storage_key: string; created_by: string; campaign_id: string | null; media_type: ImageContentType; width: number; height: number; size_bytes: number; thumbnail_bytes: number; checksum: string; thumbnail_checksum: string };
export type PreparedItemImage = { record: ItemImageRecord; description: string };
const root = () => join(resolveMediaRoot(), "items");
export const imageChecksum = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export class ItemImageMissing extends Error {}
export const itemImageDescriptor = (record: ItemImageRecord, description: string): ImageDescriptor => ({ fileId: record.id, description, contentType: record.media_type, width: record.width, height: record.height, sizeBytes: record.size_bytes, checksum: record.checksum });
export function imageDescriptorMatches(record: ItemImageRecord, image: ImageDescriptor): boolean {
  return image.fileId === record.id && image.contentType === record.media_type && image.width === record.width && image.height === record.height && image.sizeBytes === record.size_bytes && image.checksum === record.checksum;
}
export async function discardPreparedItemImage(image: PreparedItemImage) {
  for (const name of [image.record.storage_key, `${image.record.storage_key}.thumb.webp`]) await unlink(join(root(), name)).catch(() => {});
}
export async function prepareItemImage(input: { dataBase64: string; contentType: ImageContentType; description: string }, scan: ImageScanner, actorId: string, campaignId: string | null): Promise<PreparedItemImage> {
  if (typeof input.description !== "string" || !input.description.trim() || input.description.length > 500) throw new ImageProcessingError("bad_request", "Describe the image in 1–500 characters.");
  const safe = await processImage(input, scan), id = randomUUID();
  const image: PreparedItemImage = { description: input.description.trim(), record: { id, storage_key: id, created_by: actorId, campaign_id: campaignId, media_type: safe.contentType, width: safe.width, height: safe.height, size_bytes: safe.bytes.length, thumbnail_bytes: safe.thumbnail.length, checksum: safe.checksum, thumbnail_checksum: imageChecksum(safe.thumbnail) } };
  await mkdir(root(), { recursive: true });
  await writeFile(join(root(), id), safe.bytes, { mode: 0o600, flag: "wx" });
  try { await writeFile(join(root(), `${id}.thumb.webp`), safe.thumbnail, { mode: 0o600, flag: "wx" }); }
  catch (error) { await discardPreparedItemImage(image); throw error; }
  return image;
}
/**
 * Design 7.8 (issue #102): the quota counts stored assets. Releasing every
 * asset that loses its last reference keeps that equal to the retained art.
 * The check runs before the replaced asset is released, so a replacement at
 * the limit needs one free slot.
 */
export async function insertPreparedItemImage(client: PoolClient, image: PreparedItemImage) {
  const row = image.record;
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`item-image-owner:${row.created_by}`]);
  const usage = (await client.query<{ count: string; bytes: string }>("SELECT count(*)::text count,COALESCE(sum(size_bytes+thumbnail_bytes),0)::text bytes FROM item_image_assets WHERE created_by=$1 OR ($2::uuid IS NOT NULL AND campaign_id=$2)", [row.created_by, row.campaign_id])).rows[0]!;
  if (Number(usage.count) >= 256 || Number(usage.bytes) + row.size_bytes + row.thumbnail_bytes > 100 * 1024 * 1024) throw new ImageProcessingError("too_large", "Item image storage has reached its 100 MiB or 256 image quota.");
  await client.query("INSERT INTO item_image_assets(id,storage_key,created_by,campaign_id,media_type,width,height,size_bytes,thumbnail_bytes,checksum,thumbnail_checksum) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", [row.id, row.storage_key, row.created_by, row.campaign_id, row.media_type, row.width, row.height, row.size_bytes, row.thumbnail_bytes, row.checksum, row.thumbnail_checksum]);
}
// Every retained reference to item art is one of these rows. JSON descriptors
// are served only through them: system drafts/packages need a
// system_image_permissions row, character entries need their pinned/override
// row. The Systems Module drops a permission once no draft or version of that
// system uses the art (releaseSystemImages).
const RELEASE_ITEM_IMAGE = `DELETE FROM item_image_assets a WHERE a.id=$1
  AND NOT EXISTS(SELECT 1 FROM system_image_permissions WHERE asset_id=a.id)
  AND NOT EXISTS(SELECT 1 FROM character_entry_images WHERE pinned_asset_id=a.id)
  AND NOT EXISTS(SELECT 1 FROM character_entry_images WHERE asset_id=a.id)
  AND NOT EXISTS(SELECT 1 FROM campaign_item_template_revisions WHERE image_asset_id=a.id)
  AND NOT EXISTS(SELECT 1 FROM campaign_proposal_images WHERE asset_id=a.id)
  RETURNING a.storage_key`;
// Owner decision on PR #108 (option 2): a superseded template revision keeps
// its link to earlier art while anything else retains that art (for example a
// placed copy's pin). Only the current revision is read or placed, so these
// links alone do not retain the art: the release drops them in the same
// savepoint as the delete, and keeps them when the delete finds another
// reference.
const CLEAR_SUPERSEDED_TEMPLATE_LINKS = `UPDATE campaign_item_template_revisions r SET image_asset_id=NULL
  FROM campaign_item_templates t
 WHERE r.template_id=t.id AND r.image_asset_id=$1 AND r.content_revision<t.content_revision`;
/**
 * Deletes candidate assets that no parent row references any longer, in the
 * caller's transaction, after it changed its own link. Pass the returned keys
 * to removeReleasedItemImages once that transaction has committed.
 */
export async function releaseItemImages(client: PoolClient, candidates: Iterable<string | null | undefined>): Promise<string[]> {
  const released: string[] = [];
  // Sorted, so transactions releasing several of the same assets take their
  // per-asset release locks in one order and cannot deadlock.
  const ids = [...new Set([...candidates].filter((value): value is string => typeof value === "string"))].sort();
  for (const id of ids) {
    const key = await deleteUnreferencedAsset(client, RELEASE_ITEM_IMAGE, id, CLEAR_SUPERSEDED_TEMPLATE_LINKS);
    if (key) released.push(key);
  }
  return released;
}
export const removeReleasedItemImages = (storageKeys: readonly string[]) => removeAssetFiles("items", storageKeys);
export async function loadItemImage(client: PoolClient, id: string): Promise<ItemImageRecord> {
  const row = (await client.query<ItemImageRecord>("SELECT * FROM item_image_assets WHERE id=$1", [id])).rows[0];
  if (!row) throw new ItemImageMissing(); return row;
}
export async function readItemImageBytes(record: ItemImageRecord, thumbnail: boolean): Promise<Buffer> {
  const bytes = await readFile(join(root(), thumbnail ? `${record.storage_key}.thumb.webp` : record.storage_key)).catch(() => { throw new ItemImageMissing(); });
  if (imageChecksum(bytes) !== (thumbnail ? record.thumbnail_checksum : record.checksum)) throw new ItemImageMissing();
  return bytes;
}
