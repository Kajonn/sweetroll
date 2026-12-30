import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { withTransaction } from "../platform/transactions.ts";
import { createTestDatabase, hasTestDatabase, insertUser, type TestDatabase } from "../testing/database.ts";
import {
  ASSET_GRACE_MS,
  assetUsage,
  clearAssetRef,
  clearHolderRefs,
  createAsset,
  findAsset,
  type NewAsset,
  setAssetRef,
  sweepAssets,
} from "./assets.ts";

describe.skipIf(!hasTestDatabase)("assets", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db?.drop();
  });

  const tx = <T>(work: (client: PoolClient) => Promise<T>) => withTransaction(db.pool, work);

  /** An image that takes `totalBytes` with its thumbnail. */
  function upload(ownerId: string, totalBytes = 1000): NewAsset {
    return {
      ownerId,
      mediaType: "image/webp",
      sizeBytes: totalBytes - 10,
      thumbnailBytes: 10,
      width: 64,
      height: 48,
      sha256: "a".repeat(64),
      storageKey: `blobs/${randomUUID()}`,
    };
  }

  async function stored(ownerId: string, sizeBytes = 1000): Promise<string> {
    const created = await tx((client) => createAsset(client, upload(ownerId, sizeBytes)));
    if (!created.ok) throw new Error("quota");
    return created.asset.id;
  }

  async function waitingLocks(): Promise<number> {
    const { rows } = await db.pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
       WHERE NOT l.granted AND a.datname = current_database()`,
    );
    return Number(rows[0]?.n);
  }

  async function age(assetId: string, ms: number): Promise<void> {
    await db.pool.query(
      "UPDATE assets SET created_at = now() - $2 * interval '1 millisecond' WHERE id = $1",
      [assetId, ms],
    );
  }

  async function sweep(): Promise<string[]> {
    return tx((client) => sweepAssets(client, new Date(Date.now() - ASSET_GRACE_MS)));
  }

  it("records an upload and reads it back", async () => {
    const owner = await insertUser(db.pool);
    const input = upload(owner);

    const created = await tx((client) => createAsset(client, input));
    if (!created.ok) throw new Error("quota");
    const found = await tx((client) => findAsset(client, created.asset.id));

    expect(found).toEqual({ ...input, id: created.asset.id, createdAt: expect.any(Date) });
  });

  it("refuses an upload over the owner's byte or count quota", async () => {
    const owner = await insertUser(db.pool);
    await stored(owner, 600);
    await stored(owner, 300);

    const tooBig = await tx((client) =>
      createAsset(client, upload(owner, 200), { maxBytes: 1000, maxCount: 10 }),
    );
    const tooMany = await tx((client) =>
      createAsset(client, upload(owner, 1), { maxBytes: 10_000, maxCount: 2 }),
    );
    const fits = await tx((client) =>
      createAsset(client, upload(owner, 100), { maxBytes: 1000, maxCount: 3 }),
    );

    expect(tooBig).toEqual({
      ok: false,
      usage: { bytes: 900, count: 2 },
      quota: { maxBytes: 1000, maxCount: 10 },
    });
    expect(tooMany).toMatchObject({ ok: false });
    expect(fits).toMatchObject({ ok: true });
    expect(await tx((client) => assetUsage(client, owner))).toEqual({ bytes: 1000, count: 3 });
  });

  it("does not let concurrent uploads by one owner pass the quota together", async () => {
    const owner = await insertUser(db.pool);
    const quota = { maxBytes: 1000, maxCount: 1 };
    const held = await db.pool.connect();
    try {
      await held.query("BEGIN");
      expect(await createAsset(held, upload(owner), quota)).toMatchObject({ ok: true });

      const second = tx((client) => createAsset(client, upload(owner), quota));
      await vi.waitFor(async () => expect(await waitingLocks()).toBe(1));
      await held.query("COMMIT");

      expect(await second).toMatchObject({ ok: false, usage: { count: 1 } });
    } finally {
      held.release();
    }
  });

  it("replaces a slot and reports the asset it released", async () => {
    const owner = await insertUser(db.pool);
    const first = await stored(owner);
    const second = await stored(owner);
    const slot = { holderType: "character", holderId: randomUUID(), slot: "portrait" };

    const initial = await tx((client) => setAssetRef(client, slot, first));
    const same = await tx((client) => setAssetRef(client, slot, first));
    const replaced = await tx((client) => setAssetRef(client, slot, second));
    const cleared = await tx((client) => clearAssetRef(client, slot));
    const empty = await tx((client) => clearAssetRef(client, slot));

    expect([initial, same, replaced, cleared, empty]).toEqual([
      undefined,
      undefined,
      first,
      second,
      undefined,
    ]);
  });

  it("sweeps only unreferenced assets older than the grace period and returns their storage keys", async () => {
    const owner = await insertUser(db.pool);
    const referenced = await stored(owner);
    const released = await stored(owner);
    const fresh = await stored(owner);
    const holder = randomUUID();
    await tx((client) =>
      setAssetRef(client, { holderType: "item", holderId: holder, slot: "art" }, referenced),
    );
    await age(referenced, ASSET_GRACE_MS * 2);
    await age(released, ASSET_GRACE_MS * 2);
    const releasedKey = (await tx((client) => findAsset(client, released)))?.storageKey;

    const swept = await sweep();

    expect(swept).toContain(releasedKey);
    expect(await tx((client) => findAsset(client, released))).toBeUndefined();
    expect(await tx((client) => findAsset(client, referenced))).toBeDefined();
    expect(await tx((client) => findAsset(client, fresh))).toBeDefined();

    const cleared = await tx((client) => clearHolderRefs(client, { holderType: "item", holderId: holder }));
    expect(cleared).toEqual([referenced]);
    expect(await sweep()).toHaveLength(1);
    expect(await tx((client) => findAsset(client, referenced))).toBeUndefined();
  });

  it("will not delete an asset that is still referenced", async () => {
    const owner = await insertUser(db.pool);
    const asset = await stored(owner);
    await tx((client) =>
      setAssetRef(client, { holderType: "scene", holderId: randomUUID(), slot: "bg" }, asset),
    );

    await expect(db.pool.query("DELETE FROM assets WHERE id = $1", [asset])).rejects.toThrow(/foreign key/);
  });
});
