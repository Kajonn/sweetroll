import { randomUUID } from "node:crypto";
import type { ErrorReporter } from "@sweetroll/rules";
import type { Pool } from "pg";
import type { AssetFiles, AssetVariant } from "../platform/asset-files.ts";
import {
  type ImageMediaType,
  type ImageRefusal,
  type ImageScanner,
  makeSafeImage,
  sha256,
} from "../platform/images.ts";
import { withTransaction } from "../platform/transactions.ts";
import {
  ASSET_GRACE_MS,
  type Asset,
  type AssetQuota,
  createAsset,
  DEFAULT_ASSET_QUOTA,
  releaseAssets,
  sweepAssets,
} from "./assets.ts";

// Stores images around the commands that use them. An upload is recorded
// before its files are written and before a command attaches it, so whatever
// a crash leaves behind is an asset without references, which the sweep finds.

export type AssetStore = {
  /** Checks an upload and stores it. Release it when the command that needed it fails. */
  store(
    ownerId: string,
    upload: { bytes: Buffer; mediaType: ImageMediaType },
  ): Promise<{ ok: true; asset: Asset } | ImageRefusal>;
  /** `undefined` when the file is missing or damaged. */
  read(asset: Asset, variant: AssetVariant): Promise<Buffer | undefined>;
  /** Removes those of the assets that nothing refers to. Call it after the commit that dropped them. */
  release(assetIds: Iterable<string>): Promise<void>;
  /** Removes assets without references that are older than the grace period. */
  sweep(now?: Date): Promise<number>;
};

export function createAssetStore(deps: {
  pool: Pool;
  files: AssetFiles;
  scan: ImageScanner;
  quota?: AssetQuota;
  reportError?: ErrorReporter;
}): AssetStore {
  const { pool, files, scan, quota = DEFAULT_ASSET_QUOTA, reportError = () => {} } = deps;

  /** Best effort: the row is gone, so a file left behind can no longer be served. */
  async function removeFiles(keys: readonly string[]): Promise<void> {
    await files
      .remove(keys)
      .catch((error: unknown) => reportError(error, { operation: "assets.removeFiles" }));
  }

  async function release(assetIds: Iterable<string>): Promise<void> {
    const ids = [...new Set(assetIds)];
    if (ids.length === 0) return;
    try {
      await removeFiles(await withTransaction(pool, (tx) => releaseAssets(tx, ids)));
    } catch (error) {
      // The command itself succeeded; the sweep removes these later.
      reportError(error, { operation: "assets.release" });
    }
  }

  return {
    async store(ownerId, upload) {
      const safe = await makeSafeImage(upload.bytes, upload.mediaType, scan);
      if (!safe.ok) return safe;
      const { image } = safe;
      const storageKey = randomUUID();
      const created = await withTransaction(pool, (tx) =>
        createAsset(
          tx,
          {
            ownerId,
            mediaType: image.mediaType,
            sizeBytes: image.bytes.length,
            thumbnailBytes: image.thumbnail.length,
            width: image.width,
            height: image.height,
            sha256: image.sha256,
            storageKey,
          },
          quota,
        ),
      );
      if (!created.ok) {
        const mebibytes = Math.floor(quota.maxBytes / 1024 / 1024);
        return {
          ok: false,
          code: "too_large",
          message: `Your images take all the space you have: ${mebibytes} MiB or ${quota.maxCount} images.`,
        };
      }
      try {
        await files.write(storageKey, { image: image.bytes, thumbnail: image.thumbnail });
      } catch (error) {
        await release([created.asset.id]);
        throw error;
      }
      return created;
    },

    async read(asset, variant) {
      const bytes = await files.read(asset.storageKey, variant);
      const intact =
        bytes !== undefined &&
        (variant === "image" ? sha256(bytes) === asset.sha256 : bytes.length === asset.thumbnailBytes);
      if (intact) return bytes;
      reportError(new Error(`The ${variant} file of asset ${asset.id} is missing or damaged`), {
        operation: "assets.read",
      });
      return undefined;
    },

    release,

    async sweep(now = new Date()) {
      const cutoff = new Date(now.getTime() - ASSET_GRACE_MS);
      let removed = 0;
      for (;;) {
        const keys = await withTransaction(pool, (tx) => sweepAssets(tx, cutoff));
        if (keys.length === 0) return removed;
        await removeFiles(keys);
        removed += keys.length;
      }
    },
  };
}
