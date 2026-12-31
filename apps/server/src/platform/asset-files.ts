import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";

// Image bytes on a durable volume, two files per asset. A file appears under
// its name only when it is complete and on disk, and is never changed.

export type AssetVariant = "image" | "thumbnail";

export type AssetFiles = {
  write(key: string, content: { image: Buffer; thumbnail: Buffer }): Promise<void>;
  /** `undefined` when the file is not there. */
  read(key: string, variant: AssetVariant): Promise<Buffer | undefined>;
  /** Removing a file that is already gone is fine. */
  remove(keys: readonly string[]): Promise<void>;
};

const KEY = /^[0-9a-f-]{36}$/;

const isMissing = (error: unknown) => (error as { code?: string }).code === "ENOENT";

export function createAssetFiles(directory: string): AssetFiles {
  function path(key: string, variant: AssetVariant): string {
    if (!KEY.test(key)) throw new Error("Invalid asset key");
    return join(directory, variant === "image" ? key : `${key}.thumbnail`);
  }

  async function writeWhole(target: string, bytes: Buffer): Promise<void> {
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      const file = await open(temporary, "wx", 0o600);
      try {
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }

  return {
    async write(key, content) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      await writeWhole(path(key, "image"), content.image);
      await writeWhole(path(key, "thumbnail"), content.thumbnail);
      // The new names are durable only once the directory is written too.
      const parent = await open(directory, "r");
      try {
        await parent.sync();
      } finally {
        await parent.close();
      }
    },
    async read(key, variant) {
      try {
        return await readFile(path(key, variant));
      } catch (error) {
        if (isMissing(error)) return undefined;
        throw error;
      }
    },
    async remove(keys) {
      for (const key of keys) {
        await rm(path(key, "image"), { force: true });
        await rm(path(key, "thumbnail"), { force: true });
      }
    },
  };
}
