import { randomUUID } from "node:crypto";
import { approximateBytes, PackageCache, PublishedPackageCorruptError } from "@sweetroll/rules";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Queryable } from "../../platform/database.ts";
import { withTransaction } from "../../platform/transactions.ts";
import {
  createTestDatabase,
  hasTestDatabase,
  insertUser,
  type TestDatabase,
} from "../../testing/database.ts";
import { compiledExtension, compiledPackage, insertSystem, insertVersion } from "../../testing/systems.ts";
import { createPackageLoaders } from "./packages.ts";

describe.skipIf(!hasTestDatabase)("published package loaders", () => {
  let db: TestDatabase;
  let owner: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    owner = await insertUser(db.pool);
  });
  afterAll(async () => {
    await db?.drop();
  });

  /** Loaders that count the queries they send to the pool. */
  function counted(cache = new PackageCache()) {
    const counter = { queries: 0 };
    const pool = {
      query: (...args: unknown[]) => {
        counter.queries += 1;
        return (db.pool.query as (...values: unknown[]) => unknown)(...args);
      },
    } as unknown as Queryable;
    return { counter, cache, loaders: createPackageLoaders({ pool, cache }) };
  }

  async function publishedSystem() {
    const systemId = await insertSystem(db.pool, { ownerId: owner });
    const pkg = compiledPackage(systemId);
    await insertVersion(db.pool, systemId, pkg);
    return { systemId, pkg };
  }

  it("reads and checks a version once, also when two requests ask at the same time", async () => {
    const { pkg } = await publishedSystem();
    const { counter, loaders } = counted();
    const [first, second] = await Promise.all([
      loaders.loadSystem(pkg.versionId),
      loaders.loadSystem(pkg.versionId),
    ]);
    expect(first).toEqual(pkg);
    expect(second).toBe(first);
    expect(Object.isFrozen(first?.entities)).toBe(true);
    expect(await loaders.loadSystem(pkg.versionId)).toBe(first);
    expect(counter.queries).toBe(1);
  });

  it("does not keep a version that it read inside a transaction", async () => {
    const { cache, loaders } = counted();
    const systemId = await insertSystem(db.pool, { ownerId: owner });
    const pkg = compiledPackage(systemId);
    const undo = new Error("undo");
    await expect(
      withTransaction(db.pool, async (tx) => {
        await insertVersion(tx, systemId, pkg);
        expect(await loaders.loadSystem(pkg.versionId, tx)).toEqual(pkg);
        throw undo;
      }),
    ).rejects.toBe(undo);
    expect(cache.size).toBe(0);
    expect(await loaders.loadSystem(pkg.versionId)).toBeNull();
  });

  it("keeps neither a missing nor a corrupt version", async () => {
    const { counter, cache, loaders } = counted();
    const missing = randomUUID();
    expect(await loaders.loadSystem(missing)).toBeNull();
    expect(await loaders.loadSystem(missing)).toBeNull();
    expect(counter.queries).toBe(2);

    const systemId = await insertSystem(db.pool, { ownerId: owner });
    const pkg = compiledPackage(systemId);
    await insertVersion(db.pool, systemId, pkg, { checksum: `sha256:${"0".repeat(64)}` });
    await expect(loaders.loadSystem(pkg.versionId)).rejects.toThrow(PublishedPackageCorruptError);
    await expect(loaders.loadSystem(pkg.versionId)).rejects.toThrow(PublishedPackageCorruptError);
    expect(cache.size).toBe(0);
  });

  it("composes a version with its extensions once per set of contents", async () => {
    const { systemId, pkg } = await publishedSystem();
    const extensionId = await insertSystem(db.pool, { ownerId: owner, baseSystemId: systemId });
    const extension = compiledExtension(extensionId, pkg);
    await insertVersion(db.pool, extensionId, extension, { baseVersionId: pkg.versionId });
    const { counter, loaders } = counted();
    const refs = [{ extensionId, versionId: extension.versionId }];

    const first = await loaders.loadEffective(pkg.versionId, refs);
    if (!first.ok) throw new Error(first.error.message);
    expect(first.value.templates.map((template) => template.label)).toContain("Frost cloak");
    const second = await loaders.loadEffective(pkg.versionId, refs);
    expect(second.ok && second.value).toBe(first.value);
    expect(counter.queries).toBe(2);
    // An extension is not a system: neither loader accepts the other's version.
    expect(await loaders.loadSystem(extension.versionId)).toBeNull();
    expect(await loaders.loadExtension(pkg.versionId)).toBeNull();
  });

  it("drops the version used longest ago when the cache is full", async () => {
    const [a, b] = [await publishedSystem(), await publishedSystem()];
    const roomForOne = Math.ceil(approximateBytes(a.pkg) * 1.5);
    const { counter, cache, loaders } = counted(new PackageCache({ maxEntries: 10, maxBytes: roomForOne }));
    await loaders.loadSystem(a.pkg.versionId);
    await loaders.loadSystem(b.pkg.versionId);
    expect(cache.size).toBe(1);
    await loaders.loadSystem(b.pkg.versionId);
    expect(counter.queries).toBe(2);
    await loaders.loadSystem(a.pkg.versionId);
    expect(counter.queries).toBe(3);
  });
});
