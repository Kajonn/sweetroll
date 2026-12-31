import type { ImageState } from "@sweetroll/contracts";
import { type CommandMeta, type CommandResult, staleRevision } from "../../kernel/command.ts";
import { changeImage, type ImageUpload } from "../../kernel/image-commands.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { AssetVariant } from "../../platform/asset-files.ts";
import { mayUseVersion } from "../../policy/systems.ts";
import { draftArt, findArt, versionArt } from "./art.ts";
import { changeArt } from "./drafts.ts";
import { findVersion } from "./records.ts";
import { notFound, type SystemServices } from "./services.ts";
import { openDraft } from "./workspace.ts";

// The art of one item template: reading, uploading, removing and downloading.

type ArtTarget = { readonly systemId: string; readonly templateId: string };

export async function readArt(
  services: SystemServices,
  principal: Principal,
  { systemId, templateId }: ArtTarget,
): Promise<ImageState | undefined> {
  const open = await openDraft(services, principal, systemId, { right: "read" });
  const template = open?.draft.document.templates.find(({ id }) => id === templateId);
  return open && template && { revision: open.draft.revision, image: template.image ?? null };
}

/** Sets the art, or removes it when `upload` is null. */
export async function setArt(
  services: SystemServices,
  principal: Principal,
  target: ArtTarget,
  upload: ImageUpload | null,
  meta: CommandMeta,
): Promise<CommandResult<ImageState>> {
  const open = await openDraft(services, principal, target.systemId, { right: "author" });
  if (open === undefined) return notFound;
  const { revision, document } = open.draft;
  return changeImage(services, principal, target, upload, meta, {
    feature: changeArt,
    revision,
    refuse() {
      if (!document.templates.some(({ id }) => id === target.templateId)) return notFound;
      return revision === meta.expectedRevision ? undefined : staleRevision(revision);
    },
  });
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
