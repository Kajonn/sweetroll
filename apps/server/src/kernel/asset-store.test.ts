import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type AssetFiles, createAssetFiles } from "../platform/asset-files.ts";
import { withTransaction } from "../platform/transactions.ts";
import { createTestDatabase, hasTestDatabase, insertUser, type TestDatabase } from "../testing/database.ts";
import { type AssetStore, createAssetStore } from "./asset-store.ts";
import { ASSET_GRACE_MS, assetUsage, replaceHolderRefs } from "./assets.ts";
import { runMaintenance, startMaintenance } from "./maintenance.ts";

const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!hasTestDatabase)("the asset store", () => {
  let db: TestDatabase;
  let directory: string;
  let files: AssetFiles;
  let owner: string;
  let store: AssetStore;
  let errors: string[];
  let png: Buffer;

  const storeWith = (options: Partial<Parameters<typeof createAssetStore>[0]> = {}) =>
    createAssetStore({
      pool: db.pool,
      files,
      scan: async () => "clean",
      reportError: (_error, { operation }) => errors.push(operation),
      ...options,
    });

  beforeAll(async () => {
    db = await createTestDatabase();
    png = await sharp({ create: { width: 30, height: 20, channels: 3, background: "red" } })
      .png()
      .toBuffer();
  });
  afterAll(() => db?.drop());
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "sweetroll-assets-"));
    files = createAssetFiles(directory);
    owner = await insertUser(db.pool);
    errors = [];
    store = storeWith();
    return () => rm(directory, { recursive: true, force: true });
  });

  async function stored(using = store) {
    const outcome = await using.store(owner, { bytes: png, mediaType: "image/png" });
    if (!outcome.ok) throw new Error(outcome.message);
    return outcome.asset;
  }
  const refer = (holderId: string, slots: Map<string, string>) =>
    withTransaction(db.pool, (tx) => replaceHolderRefs(tx, { holderType: "test", holderId }, slots));

  it("stores an image with its thumbnail and reads both back", async () => {
    const asset = await stored();
    expect(asset).toMatchObject({ ownerId: owner, mediaType: "image/png", width: 30, height: 20 });
    expect(await store.read(asset, "image")).toHaveLength(asset.sizeBytes);
    expect((await sharp((await store.read(asset, "thumbnail")) as Buffer).metadata()).format).toBe("webp");
    expect(await readdir(directory)).toHaveLength(2);
  });

  it("does not serve a damaged or missing file", async () => {
    const asset = await stored();
    await writeFile(join(directory, asset.storageKey), Buffer.alloc(asset.sizeBytes));
    expect(await store.read(asset, "image")).toBeUndefined();
    await files.remove([asset.storageKey]);
    expect(await store.read(asset, "thumbnail")).toBeUndefined();
    expect(errors).toEqual(["assets.read", "assets.read"]);
  });

  it("keeps nothing of an upload over the quota or whose files cannot be written", async () => {
    const small = storeWith({ quota: { maxBytes: 100 * 1024 * 1024, maxCount: 1 } });
    await stored(small);
    expect(await small.store(owner, { bytes: png, mediaType: "image/png" })).toMatchObject({
      ok: false,
      code: "too_large",
      message: "Your images take all the space you have: 100 MiB or 1 images.",
    });
    const full = { ...files, write: () => Promise.reject(new Error("disk full")) };
    await expect(stored(storeWith({ files: full }))).rejects.toThrow("disk full");
    expect((await withTransaction(db.pool, (tx) => assetUsage(tx, owner))).count).toBe(1);
    expect(await readdir(directory)).toHaveLength(2);
  });

  it("releases only what nothing refers to", async () => {
    const [kept, replaced] = [await stored(), await stored()];
    const holder = randomUUID();
    await refer(
      holder,
      new Map([
        ["one", kept.id],
        ["two", replaced.id],
      ]),
    );
    await store.release([kept.id, replaced.id]);
    expect(await readdir(directory)).toHaveLength(4);

    const dropped = await refer(holder, new Map([["one", kept.id]]));
    expect(dropped).toEqual([replaced.id]);
    await store.release(dropped);
    expect((await readdir(directory)).sort()).toEqual([kept.storageKey, `${kept.storageKey}.thumbnail`]);
  });

  it("reports a file that it could not remove, without failing", async () => {
    const asset = await stored();
    const stuck = { ...files, remove: () => Promise.reject(new Error("read-only")) };
    await storeWith({ files: stuck }).release([asset.id]);
    expect(errors).toEqual(["assets.removeFiles"]);
  });

  describe("maintenance", () => {
    const reportError = () => {};
    const inEightDays = () => new Date(Date.now() + 8 * DAY);

    it("removes unused images after the grace period, and old receipts, sessions and tokens", async () => {
      const [used] = [await stored(), await stored()];
      await refer(randomUUID(), new Map([["one", used.id]]));
      const insert = (table: string, columns: string, values: string) =>
        db.pool.query(`INSERT INTO ${table} (user_id, ${columns}) VALUES ($1, ${values})`, [owner]);
      const [live, dead] = ["now() + interval '30 days'", "now()"];
      for (const [name, expires] of [
        ["a", live],
        ["b", dead],
      ] as const) {
        const hash = name.repeat(64);
        await insert("sessions", "token_hash, expires_at", `'${hash}', ${expires}`);
        await insert(
          "personal_access_tokens",
          "token_hash, label, scopes, expires_at",
          `'${hash}', 't', '{systems:read}', ${expires}`,
        );
        await insert(
          "command_receipts",
          "idempotency_key, command_kind, input_hash, result, expires_at",
          `'${name}', 'test', '${hash}', '{}', ${expires}`,
        );
      }
      const remaining = async () => {
        const { rows } = await db.pool.query<{ total: number }>(
          `SELECT ((SELECT count(*) FROM sessions WHERE user_id = $1)
             + (SELECT count(*) FROM personal_access_tokens WHERE user_id = $1)
             + (SELECT count(*) FROM command_receipts WHERE user_id = $1))::int AS total`,
          [owner],
        );
        return rows[0]?.total;
      };

      const soon = new Date(Date.now() + ASSET_GRACE_MS - 60_000);
      expect(await runMaintenance({ pool: db.pool, assets: store, reportError }, soon)).toBe(true);
      expect([await remaining(), (await readdir(directory)).length]).toEqual([6, 4]);

      expect(await runMaintenance({ pool: db.pool, assets: store, reportError }, inEightDays())).toBe(true);
      expect(await remaining()).toBe(3);
      expect((await readdir(directory)).sort()).toEqual([used.storageKey, `${used.storageKey}.thumbnail`]);
    });

    it("runs in one place at a time, and gives the lock back when it fails", async () => {
      let finish = () => {};
      let begin = () => {};
      const begun = new Promise<void>((resolve) => {
        begin = resolve;
      });
      const slow = {
        sweep: () =>
          new Promise<number>((resolve) => {
            finish = () => resolve(0);
            begin();
          }),
      };
      const first = runMaintenance({ pool: db.pool, assets: slow, reportError });
      await begun;
      expect(await runMaintenance({ pool: db.pool, assets: store, reportError })).toBe(false);
      finish();
      expect(await first).toBe(true);

      const failing = { sweep: () => Promise.reject(new Error("broken")) };
      await expect(runMaintenance({ pool: db.pool, assets: failing, reportError })).rejects.toThrow("broken");
      // The database frees the lock once it notices that the connection is closed.
      await expect.poll(() => runMaintenance({ pool: db.pool, assets: store, reportError })).toBe(true);
    });

    it("repeats, reports a failure and stops", async () => {
      let runs = 0;
      const seen: string[] = [];
      const assets = {
        sweep: async () => {
          runs += 1;
          throw new Error("broken");
        },
      };
      const report = (_error: unknown, { operation }: { operation: string }) => void seen.push(operation);
      const stop = startMaintenance({ pool: db.pool, assets, reportError: report }, 10);
      await expect.poll(() => seen.length).toBeGreaterThan(1);
      await stop();
      const after = runs;
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(runs).toBe(after);
      expect(seen[0]).toBe("maintenance");
    });
  });
});
