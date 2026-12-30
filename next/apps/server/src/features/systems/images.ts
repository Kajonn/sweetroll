import type { ImageState } from "@sweetroll/contracts";
import {
  type CommandMeta,
  type CommandResult,
  failure,
  findReplay,
  runCommand,
  staleRevision,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { AssetVariant } from "../../platform/asset-files.ts";
import { decodeBase64, type ImageMediaType, sha256 } from "../../platform/images.ts";
import { mayUseVersion } from "../../policy/systems.ts";
import { describeAsset, draftArt, findArt, versionArt } from "./art.ts";
import { type ChangeArt, changeArt } from "./drafts.ts";
import { findVersion } from "./records.ts";
import { notFound, type SystemServices } from "./services.ts";
import { openDraft } from "./workspace.ts";

// The art of one item template: reading, uploading, removing and downloading.

type ArtTarget = { readonly systemId: string; readonly templateId: string };
export type ArtUpload = {
  readonly description: string;
  readonly contentType: ImageMediaType;
  readonly dataBase64: string;
};

export async function readArt(
  services: SystemServices,
  principal: Principal,
  { systemId, templateId }: ArtTarget,
): Promise<ImageState | undefined> {
  const open = await openDraft(services, principal, systemId, { right: "read" });
  const template = open?.draft.document.templates.find(({ id }) => id === templateId);
  return open && template && { revision: open.draft.revision, image: template.image ?? null };
}

/**
 * Sets the art, or removes it when `upload` is null. The image is checked and
 * stored before the command that attaches it, and goes again if that fails.
 */
export async function setArt(
  services: SystemServices,
  principal: Principal,
  target: ArtTarget,
  upload: ArtUpload | null,
  meta: CommandMeta,
): Promise<CommandResult<ImageState>> {
  const open = await openDraft(services, principal, target.systemId, { right: "author" });
  if (open === undefined) return notFound;

  let request: ChangeArt["upload"] = null;
  let bytes: Buffer | undefined;
  if (upload !== null) {
    const decoded = decodeBase64(upload.dataBase64);
    if (!decoded.ok) return failure(decoded.code, decoded.message);
    const description = upload.description.trim();
    if (description === "") return failure("bad_request", "Describe the image.");
    bytes = decoded.bytes;
    request = { description, contentType: upload.contentType, sha256: sha256(bytes) };
  }

  const dropped: string[] = [];
  const change = changeArt(dropped);
  const command = { ...target, upload: request };
  const replayed = await findReplay<ImageState>(services, change, principal, command, meta);
  if (replayed !== undefined) {
    // An answer from before the last change may name an image that is gone.
    const outdated = replayed.ok && replayed.result.revision !== open.draft.revision;
    return outdated ? staleRevision(open.draft.revision) : replayed;
  }
  if (!open.draft.document.templates.some(({ id }) => id === target.templateId)) return notFound;
  if (open.draft.revision !== meta.expectedRevision) return staleRevision(open.draft.revision);

  let stored: string | undefined;
  let attached = false;
  try {
    let image: ChangeArt["image"] = null;
    if (request !== null && bytes !== undefined) {
      const saved = await services.assets.store(principal.userId, {
        bytes,
        mediaType: request.contentType as ImageMediaType,
      });
      if (!saved.ok) return failure(saved.code, saved.message);
      stored = saved.asset.id;
      image = describeAsset(saved.asset, request.description);
    }
    const outcome = await runCommand(services.kernel, change, principal, { ...command, image }, meta);
    attached = outcome.ok && !outcome.replayed;
    return outcome;
  } finally {
    await services.assets.release(attached || stored === undefined ? dropped : [stored]);
  }
}

export type ArtSource =
  | { readonly kind: "draft"; readonly systemId: string }
  | { readonly kind: "version"; readonly versionId: string };

/** The bytes of an image that a draft or version still shows. */
export async function downloadArt(
  services: SystemServices,
  principal: Principal,
  source: ArtSource,
  image: { readonly templateId: string; readonly fileId: string },
  variant: AssetVariant,
): Promise<{ contentType: string; bytes: Buffer } | undefined> {
  if (source.kind === "draft") {
    if ((await openDraft(services, principal, source.systemId, { right: "read" })) === undefined)
      return undefined;
  } else {
    const found = await findVersion(services.pool, source.versionId);
    if (found === undefined || !mayUseVersion(principal, found.system, found.version)) return undefined;
  }
  const holder = source.kind === "draft" ? draftArt(source.systemId) : versionArt(source.versionId);
  const asset = await findArt(services.pool, holder, image.templateId, image.fileId);
  const bytes = asset && (await services.assets.read(asset, variant));
  return asset && bytes && { contentType: variant === "thumbnail" ? "image/webp" : asset.mediaType, bytes };
}
