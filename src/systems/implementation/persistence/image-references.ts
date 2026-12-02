import type { PoolClient } from "pg";
import type { SystemDocumentV1, SystemPackageV1 } from "../package/schema/index.js";
import type { ImageDescriptor } from "../../../platform/image-attachment.js";
import { imageDescriptorMatches, insertPreparedItemImage, releaseItemImages, type ItemImageRecord, type PreparedItemImage } from "../../../platform/item-image-storage.js";

export class InvalidSystemImage extends Error { constructor() { super("An image reference is unavailable to this system."); } }
export function systemImages(document: SystemDocumentV1 | SystemPackageV1): ImageDescriptor[] {
  return document.templates.flatMap(template => template.image ? [template.image] : []);
}
export async function assertSystemImages(client: PoolClient, systemId: string, document: SystemDocumentV1 | SystemPackageV1) {
  const images = systemImages(document); if (!images.length) return;
  const rows = await client.query<ItemImageRecord>("SELECT a.* FROM item_image_assets a JOIN system_image_permissions p ON p.asset_id=a.id WHERE p.system_id=$1 AND a.id=ANY($2::uuid[])", [systemId, images.map(i => i.fileId)]);
  const allowed = new Map(rows.rows.map(row => [row.id, row]));
  for (const image of images) { const row = allowed.get(image.fileId); if (!row || !image.description.trim() || !imageDescriptorMatches(row, image)) throw new InvalidSystemImage(); }
}
/** File IDs a stored draft/package uses; tolerant of documents that failed assessment. */
export function systemImageIds(document: unknown): Set<string> {
  const templates = (document as { templates?: unknown } | null)?.templates;
  return new Set(Array.isArray(templates) ? templates.flatMap((template: { image?: { fileId?: unknown } } | null) => typeof template?.image?.fileId === "string" ? [template.image.fileId] : []) : []);
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// The containment pattern matches any template whose image has this file ID.
const usesImage = "jsonb_build_object('templates',jsonb_build_array(jsonb_build_object('image',jsonb_build_object('fileId',p.asset_id::text))))";
/**
 * Design 7.8 (issue #102): a system retains art while its current draft or
 * one of its published versions uses it. For candidates neither uses any more,
 * this drops the system's permission and releases the asset when nothing else
 * (another system's permission, a placed copy, a campaign link) retains it.
 * Runs after the draft write, under the system row lock that publication also
 * takes. Returns storage keys to remove after commit.
 */
export async function releaseSystemImages(client: PoolClient, systemId: string, candidates: Iterable<string>): Promise<string[]> {
  const ids = [...new Set(candidates)].filter(id => UUID.test(id));
  if (!ids.length) return [];
  const dropped = await client.query<{ asset_id: string }>(`DELETE FROM system_image_permissions p WHERE p.system_id=$1 AND p.asset_id=ANY($2::uuid[])
    AND NOT EXISTS(SELECT 1 FROM system_drafts d WHERE d.system_id=p.system_id AND d.document_json @> ${usesImage})
    AND NOT EXISTS(SELECT 1 FROM system_versions v WHERE v.system_id=p.system_id AND v.package_json @> ${usesImage})
    RETURNING p.asset_id`, [systemId, ids]);
  return releaseItemImages(client, dropped.rows.map(row => row.asset_id));
}
export async function saveSystemImages(client: PoolClient, systemId: string, document: SystemDocumentV1, prepared: PreparedItemImage[] = [], retained: string[] = []) {
  for (const image of prepared) await insertPreparedItemImage(client, image);
  for (const id of [...prepared.map(image => image.record.id), ...retained]) await client.query("INSERT INTO system_image_permissions(system_id,asset_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [systemId, id]);
  await assertSystemImages(client, systemId, document);
}
