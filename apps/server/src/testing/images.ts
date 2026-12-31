import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import sharp from "sharp";
import { type AssetStore, createAssetStore } from "../kernel/asset-store.ts";
import { createAssetFiles } from "../platform/asset-files.ts";
import type { TestClient } from "./api.ts";

// Pictures and a place to keep them, for tests that upload some.

type Verdict = () => Promise<"clean" | "infected">;

export type TestAssets = {
  readonly store: AssetStore;
  readonly directory: string;
  /** What the scanner says from now on. */
  setVerdict(verdict: Verdict): void;
  /** How many images the person has, in the database. */
  kept(client: TestClient): Promise<number>;
  remove(): Promise<void>;
};

export async function createTestAssets(pool: pg.Pool, maxCount = 100): Promise<TestAssets> {
  let verdict: Verdict = async () => "clean";
  const directory = await mkdtemp(join(tmpdir(), "sweetroll-art-"));
  return {
    directory,
    store: createAssetStore({
      pool,
      files: createAssetFiles(directory),
      scan: () => verdict(),
      quota: { maxBytes: 100 * 1024 * 1024, maxCount },
    }),
    setVerdict(next) {
      verdict = next;
    },
    async kept(client) {
      const { rows } = await pool.query("SELECT 1 FROM assets WHERE owner_id = $1", [client.userId]);
      return rows.length;
    },
    remove: () => rm(directory, { recursive: true, force: true }),
  };
}

export const picture = (background: string): Promise<Buffer> =>
  sharp({ create: { width: 40, height: 30, channels: 3, background } })
    .png()
    .toBuffer();

/** A detailed picture, about as large in bytes as a photo of its size. */
export const noise = (width: number, height: number): Promise<Buffer> =>
  sharp({
    create: {
      width,
      height,
      channels: 3,
      noise: { type: "gaussian", mean: 128, sigma: 40 },
      background: "#808080",
    },
  })
    .blur(1.2)
    .jpeg({ quality: 85 })
    .toBuffer();
