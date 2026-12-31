import type { ImageDescriptor } from "@sweetroll/rules/schema";
import type { Queryable } from "../platform/database.ts";
import { decodeBase64, type ImageMediaType, sha256 } from "../platform/images.ts";
import type { AssetStore } from "./asset-store.ts";
import type { Asset } from "./assets.ts";
import {
  type CommandFailure,
  type CommandMeta,
  type CommandResult,
  type Feature,
  failure,
  findReplay,
  type Kernel,
  runCommand,
  staleRevision,
} from "./command.ts";
import type { Principal } from "./principal.ts";

// Setting or removing a picture. The image is checked and stored before the
// command that attaches it, and goes again if that command fails.

export type ImageUpload = {
  readonly description: string;
  readonly contentType: ImageMediaType;
  readonly dataBase64: string;
};

/** What a command on a picture carries next to its target. */
export type ImageChange = {
  /** What the person sent, so that a retry is recognized. Null removes the picture. */
  readonly upload: {
    readonly description: string;
    readonly contentType: string;
    readonly sha256: string;
  } | null;
  /** The stored image; not part of what a retry must send again. */
  readonly image: ImageDescriptor | null;
};

export const describeAsset = (asset: Asset, description: string): ImageDescriptor => ({
  fileId: asset.id,
  description,
  contentType: asset.mediaType,
  width: asset.width,
  height: asset.height,
  sizeBytes: asset.sizeBytes,
  checksum: asset.sha256,
});

export async function changeImage<
  Target extends object,
  Aggregate,
  Change,
  Result extends { readonly revision: number },
>(
  services: { readonly pool: Queryable; readonly kernel: Kernel; readonly assets: AssetStore },
  principal: Principal,
  target: Target,
  upload: ImageUpload | null,
  meta: CommandMeta,
  attach: {
    /** The command; it puts the assets it lets go into `dropped`. */
    readonly feature: (dropped: string[]) => Feature<Target & ImageChange, Aggregate, Change, Result>;
    /** The revision that the answer of a retry must have to still be true. */
    readonly revision: number;
    /** Refuses what the command would refuse anyway, before anything is stored. */
    readonly refuse: () => CommandFailure | undefined;
  },
): Promise<CommandResult<Result>> {
  let request: ImageChange["upload"] = null;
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
  const feature = attach.feature(dropped);
  const command = { ...target, upload: request };
  const replayed = await findReplay<Result>(services, feature, principal, command, meta);
  if (replayed !== undefined) {
    // An answer from before the last change may name an image that is gone.
    const outdated = replayed.ok && replayed.result.revision !== attach.revision;
    return outdated ? staleRevision(attach.revision) : replayed;
  }
  const refused = attach.refuse();
  if (refused !== undefined) return refused;

  let stored: string | undefined;
  let attached = false;
  try {
    let image: ImageDescriptor | null = null;
    if (upload !== null && request !== null && bytes !== undefined) {
      const saved = await services.assets.store(principal.userId, { bytes, mediaType: upload.contentType });
      if (!saved.ok) return failure(saved.code, saved.message);
      stored = saved.asset.id;
      image = describeAsset(saved.asset, request.description);
    }
    const outcome = await runCommand(services.kernel, feature, principal, { ...command, image }, meta);
    attached = outcome.ok && !outcome.replayed;
    return outcome;
  } finally {
    await services.assets.release(attached || stored === undefined ? dropped : [stored]);
  }
}
