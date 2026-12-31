import type { Static } from "@sinclair/typebox";
import type { SystemExportV1 } from "@sweetroll/rules/package";
import type { ImageDescriptor, SystemImageManifestSchema } from "@sweetroll/rules/schema";
import { holderAssets } from "../../kernel/assets.ts";
import { type CommandFailure, type CommandResult, failure } from "../../kernel/command.ts";
import { describeAsset } from "../../kernel/image-commands.ts";
import type { Principal } from "../../kernel/principal.ts";
import { decodeBase64, sha256 } from "../../platform/images.ts";
import { systemRights } from "../../policy/systems.ts";
import { versionArt } from "./art.ts";
import { findVersion } from "./records.ts";
import { notFound, type SystemServices } from "./services.ts";

// Exports carry a published package and the bytes of its art, and no account
// identifiers. An import takes nothing in an export on trust.

const MAX_EXPORT_BYTES = 16 * 1024 * 1024;
const MAX_ART_BYTES = 10 * 1024 * 1024;
const ART_TOO_LARGE = "The images of an export may take at most 10 MiB together.";

type ExportedImage = Static<typeof SystemImageManifestSchema>;

export async function exportVersion(
  services: SystemServices,
  principal: Principal,
  versionId: string,
): Promise<CommandResult<SystemExportV1>> {
  const found = await findVersion(services.pool, versionId);
  if (found === undefined || found.system.kind !== "system") return notFound;
  if (!systemRights(principal, found.system).read) return notFound;
  const pkg = await services.packages.loadSystem(versionId);
  if (pkg === null) return notFound;

  const images: ExportedImage[] = [];
  let artBytes = 0;
  const assets = await holderAssets(services.pool, versionArt(versionId));
  // One file may be the art of several items.
  for (const asset of new Map([...assets.values()].map((entry) => [entry.id, entry])).values()) {
    artBytes += asset.sizeBytes;
    if (artBytes > MAX_ART_BYTES) return failure("too_large", ART_TOO_LARGE);
    const bytes = await services.assets.read(asset, "image");
    if (bytes === undefined) return failure("unprocessable", "The file of an image is missing.");
    images.push({
      fileId: asset.id,
      checksum: asset.sha256,
      contentType: asset.mediaType,
      dataBase64: bytes.toString("base64"),
    });
  }
  const result: SystemExportV1 = {
    schemaVersion: "1.0",
    mediaType: "application/vnd.sweetroll.system+json;version=1",
    exportedAt: new Date().toISOString(),
    package: pkg,
    ...(images.length > 0 && { images }),
  };
  if (Buffer.byteLength(JSON.stringify(result)) > MAX_EXPORT_BYTES) {
    return failure("too_large", "The export is larger than 16 MiB.");
  }
  return { ok: true, result, replayed: false };
}

type ImportedArt = { ok: true; images: Map<string, ImageDescriptor>; stored: string[] } | CommandFailure;

const mismatch = failure("unprocessable", "The images of this export do not match its package.");

/** Reads the art of an export and checks it against the package, before anything is stored. */
function readArt(content: SystemExportV1): { ok: true; files: Map<string, Buffer> } | CommandFailure {
  const uses = content.package.templates.flatMap(({ image }) => (image === undefined ? [] : [image]));
  const wanted = new Set(uses.map((image) => image.fileId));
  const files = new Map<string, Buffer>();
  let total = 0;
  for (const image of content.images ?? []) {
    const decoded = decodeBase64(image.dataBase64);
    if (!decoded.ok) return failure(decoded.code, decoded.message);
    total += decoded.bytes.length;
    if (total > MAX_ART_BYTES) return failure("too_large", ART_TOO_LARGE);
    if (files.has(image.fileId) || !wanted.has(image.fileId)) return mismatch;
    if (sha256(decoded.bytes) !== image.checksum) return mismatch;
    files.set(image.fileId, decoded.bytes);
  }
  const manifest = new Map((content.images ?? []).map((image) => [image.fileId, image]));
  for (const use of uses) {
    const file = files.get(use.fileId);
    const listed = manifest.get(use.fileId);
    if (file === undefined || file.length !== use.sizeBytes || use.description.trim() === "") return mismatch;
    if (listed?.checksum !== use.checksum || listed.contentType !== use.contentType) return mismatch;
  }
  return { ok: true, files };
}

/** Stores the importer's own copy of each image, after the same checks as an upload. */
export async function importArt(
  services: SystemServices,
  ownerId: string,
  content: SystemExportV1,
): Promise<ImportedArt> {
  const read = readArt(content);
  if (!read.ok) return read;
  const images = new Map<string, ImageDescriptor>();
  const stored: string[] = [];
  let complete = false;
  try {
    for (const { fileId, contentType } of content.images ?? []) {
      const bytes = read.files.get(fileId) as Buffer;
      const saved = await services.assets.store(ownerId, { bytes, mediaType: contentType });
      if (!saved.ok) return failure(saved.code, saved.message);
      stored.push(saved.asset.id);
      images.set(fileId, describeAsset(saved.asset, ""));
    }
    complete = true;
    return { ok: true, images, stored };
  } finally {
    if (!complete) await services.assets.release(stored);
  }
}
