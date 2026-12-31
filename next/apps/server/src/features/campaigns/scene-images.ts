import { randomUUID } from "node:crypto";
import type { Media } from "@sweetroll/contracts";
import { type Asset, clearHolderRefs, holderAssets, replaceHolderRefs } from "../../kernel/assets.ts";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  failure,
  findReplay,
  reject,
  runCommand,
} from "../../kernel/command.ts";
import type { ImageUpload } from "../../kernel/image-commands.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { AssetVariant } from "../../platform/asset-files.ts";
import type { Queryable } from "../../platform/database.ts";
import { decodeBase64, type ImageMediaType, sha256 } from "../../platform/images.ts";
import { type After, pageOf } from "../../platform/pages.ts";
import type { CharacterServices } from "../characters/services.ts";
import { isInScene } from "../scenes/records.ts";
import { notFound } from "../systems/services.ts";
import { changedForGms } from "./changes.ts";
import {
  campaignTrace,
  enterCampaign,
  inCampaign,
  type OnCampaign,
  refuseClosed,
  refuseNotGm,
} from "./commands.ts";
import { type OpenCampaign, openCampaign } from "./records.ts";

// The pictures that a campaign's scenes are drawn on. Only GMs handle them;
// what a player or a display sees of one is up to the scene.

const holderOf = (holderId: string) => ({ holderType: "campaign_image", holderId });
const SLOT = "image";

type ImageRow = {
  id: string;
  campaign_id: string;
  name: string;
  revision: number;
  media_type: ImageMediaType;
  size_bytes: number;
  width: number;
  height: number;
  sha256: string;
};

const toMedia = (row: ImageRow): Media => ({
  fileId: row.id,
  campaignId: row.campaign_id,
  name: row.name,
  mediaType: row.media_type,
  sizeBytes: row.size_bytes,
  width: row.width,
  height: row.height,
  checksum: row.sha256,
  revision: row.revision,
});

const IMAGES = `SELECT i.id, i.campaign_id, i.name, i.revision, a.media_type, a.size_bytes, a.width, a.height, a.sha256
  FROM campaign_images i
    JOIN asset_refs r ON r.holder_type = 'campaign_image' AND r.holder_id = i.id
    JOIN assets a ON a.id = r.asset_id`;

async function findImage(
  tx: Queryable,
  { campaign }: OpenCampaign,
  fileId: string,
): Promise<Media | undefined> {
  const { rows } = await tx.query<ImageRow>(`${IMAGES} WHERE i.campaign_id = $1 AND i.id = $2`, [
    campaign.campaignId,
    fileId,
  ]);
  return rows[0] && toMedia(rows[0]);
}

async function listImages(tx: Queryable, campaignId: string, { limit, after }: After) {
  const { rows } = await tx.query<ImageRow>(
    `${IMAGES} WHERE i.campaign_id = $1 AND ($2::uuid IS NULL OR i.id > $2) ORDER BY i.id LIMIT $3`,
    [campaignId, after?.[0] ?? null, limit + 1],
  );
  return pageOf(rows, limit, toMedia, (row) => [row.id]);
}

export async function listCampaignImages(
  tx: Queryable,
  principal: Principal,
  { campaignId }: OnCampaign,
  page: After,
): Promise<CommandResult<{ items: Media[]; last: string[] | null }>> {
  const entered = await enterCampaign(tx, principal, campaignId, "gm");
  if (!entered.ok) return entered;
  const result = await listImages(tx, entered.result.campaign.campaignId, page);
  return { ok: true, replayed: false, result };
}

type AddImage = OnCampaign & {
  readonly name: string;
  readonly contentType: ImageMediaType;
  readonly sha256: string;
  /** The stored upload, and the ID it gets here; not part of what a retry sends again. */
  readonly stored?: { readonly fileId: string; readonly asset: Asset };
};
type Added = { readonly media: Media; readonly assetId: string };

const refuseChange = (open: OpenCampaign) => refuseNotGm(open) ?? refuseClosed(open);

const addFeature: Feature<AddImage, OpenCampaign, Added, Media> = {
  ...inCampaign,
  kind: "campaign_image.add",
  receiptInput: ({ stored: _stored, ...request }) => request,
  load: (tx, { campaignId }, principal) => openCampaign(tx, principal, campaignId, "shared"),
  decide(open, { name, stored }) {
    const refused = refuseChange(open);
    if (refused !== undefined) return refused;
    if (stored === undefined) throw new Error("An image has to be stored first.");
    const { fileId, asset } = stored;
    const { campaignId } = open.campaign;
    const media: Media = {
      fileId,
      campaignId,
      name,
      mediaType: asset.mediaType,
      sizeBytes: asset.sizeBytes,
      width: asset.width,
      height: asset.height,
      checksum: asset.sha256,
      revision: 1,
    };
    const trace = campaignTrace(campaignId, "campaign_image_added", { fileId });
    const heard = [changedForGms(media, "image", fileId, media.revision)];
    return { ok: true, change: { media, assetId: asset.id }, result: media, ...trace, announce: heard };
  },
  async save(tx, _open, { media, assetId }) {
    await tx.query(
      "INSERT INTO campaign_images (id, campaign_id, name, revision, created_at) VALUES ($1, $2, $3, $4, now())",
      [media.fileId, media.campaignId, media.name, media.revision],
    );
    await replaceHolderRefs(tx, holderOf(media.fileId), new Map([[SLOT, assetId]]));
  },
};

export async function addCampaignImage(
  services: CharacterServices,
  principal: Principal,
  { campaignId, name: wanted }: OnCampaign & { readonly name: string },
  upload: Omit<ImageUpload, "description">,
  meta: CommandMeta,
): Promise<CommandResult<Media>> {
  const name = wanted.trim();
  if (name === "") return failure("bad_request", "Give the image a name.");
  const decoded = decodeBase64(upload.dataBase64);
  if (!decoded.ok) return failure(decoded.code, decoded.message);
  const entered = await enterCampaign(services.pool, principal, campaignId);
  if (!entered.ok) return entered;
  const { bytes } = decoded;
  const { contentType } = upload;
  const request = { campaignId, name, contentType, sha256: sha256(bytes) };
  const replayed = await findReplay<Media>(services, addFeature, principal, request, meta);
  if (replayed !== undefined) return replayed;
  // Refuses what the command would refuse anyway, before anything is stored.
  const refused = refuseChange(entered.result);
  if (refused !== undefined) return refused;
  const saved = await services.assets.store(principal.userId, { bytes, mediaType: contentType });
  if (!saved.ok) return failure(saved.code, saved.message);
  const { asset } = saved;
  let added = false;
  try {
    const command = { ...request, stored: { fileId: randomUUID(), asset } };
    const outcome = await runCommand(services.kernel, addFeature, principal, command, meta);
    added = outcome.ok && !outcome.replayed;
    return outcome;
  } finally {
    if (!added) await services.assets.release([asset.id]);
  }
}

type OnImage = OnCampaign & { readonly fileId: string };
type WithImage = OpenCampaign & { readonly media: Media; readonly inScene: boolean };

// A retry gets the first answer although the image is gone by then.
const removeFeature = (dropped: string[]): Feature<OnImage, WithImage, Media, Media> => ({
  kind: "campaign_image.remove",
  scope: "campaigns:write",
  async load(tx, { campaignId, fileId }, principal) {
    // Alone, so that no scene takes the image meanwhile.
    const open = await openCampaign(tx, principal, campaignId, "alone");
    const media = open && (await findImage(tx, open, fileId));
    return media && { ...open, media, inScene: await isInScene(tx, media.fileId) };
  },
  canAccess: inCampaign.canAccess,
  revision: ({ media }) => media.revision,
  decide(open) {
    const refused = refuseChange(open);
    if (refused !== undefined) return refused;
    const { media, inScene } = open;
    if (inScene) return reject("conflict", "A scene uses this image. Take it off the scene first.");
    const { campaignId, fileId } = media;
    const trace = campaignTrace(campaignId, "campaign_image_removed", { fileId });
    const heard = [changedForGms(media, "image", fileId, media.revision)];
    return { ok: true, change: media, result: media, ...trace, announce: heard };
  },
  async save(tx, _open, { fileId }) {
    dropped.push(...(await clearHolderRefs(tx, holderOf(fileId))));
    await tx.query("DELETE FROM campaign_images WHERE id = $1", [fileId]);
  },
});

export async function removeCampaignImage(
  services: CharacterServices,
  principal: Principal,
  target: OnImage,
  meta: CommandMeta,
): Promise<CommandResult<Media>> {
  const entered = await enterCampaign(services.pool, principal, target.campaignId, "gm");
  if (!entered.ok) return entered;
  const dropped: string[] = [];
  const outcome = await runCommand(services.kernel, removeFeature(dropped), principal, target, meta);
  if (outcome.ok) await services.assets.release(dropped);
  return outcome;
}

/** Where the bytes of an image are kept. */
export const sceneImageAsset = async (tx: Queryable, fileId: string): Promise<Asset | undefined> =>
  (await holderAssets(tx, holderOf(fileId))).get(SLOT);

/** The bytes of an image, for a GM. */
export async function downloadCampaignImage(
  services: CharacterServices,
  principal: Principal,
  { campaignId, fileId }: OnImage,
  variant: AssetVariant,
): Promise<CommandResult<{ contentType: string; bytes: Buffer }>> {
  const entered = await enterCampaign(services.pool, principal, campaignId, "gm");
  if (!entered.ok) return entered;
  const media = await findImage(services.pool, entered.result, fileId);
  const asset = media && (await sceneImageAsset(services.pool, media.fileId));
  const bytes = asset && (await services.assets.read(asset, variant));
  if (asset === undefined || bytes === undefined) return notFound;
  const contentType = variant === "thumbnail" ? "image/webp" : asset.mediaType;
  return { ok: true, replayed: false, result: { contentType, bytes } };
}
