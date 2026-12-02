import { describe, expect, it, vi } from "vitest";
import type { Pool, PoolClient } from "pg";
import {
  createPostgresPublishedExtensionLoader,
  createPostgresPublishedPackageLoader,
  PublishedPackageCorruptError,
} from "./package-loader.js";
import { createEffectivePackageLoader } from "./composition-loader.js";
import { PackageCache } from "./package-cache.js";
import { signSystemPackage } from "../package/canonical.js";
import { d20Package } from "../package/fixtures/d20.js";
import { derivedTemplateDocument } from "../package/fixtures/campaign-derived.js";
import type { ExtensionDocumentV1, ExtensionPackageV1, SystemPackageV1 } from "../package/schema/index.js";
import { compileDocument } from "../rules/compile-document.js";
import { compileExtensionDocument } from "../rules/compile-extension.js";
import { createSystemRuntime } from "../../runtime.js";

it("uses the caller transaction for a campaign-locked published source read without borrowing another connection", async () => {
  const row = {
    package_json: d20Package,
    checksum: d20Package.integrity.checksum,
  };
  const outside = vi.fn().mockResolvedValue({ rows: [row] }),
    inside = vi.fn().mockResolvedValue({ rows: [row] });
  const load = createPostgresPublishedPackageLoader({
    query: outside,
  } as unknown as Pool);
  await (load as (id: string, client: PoolClient) => Promise<unknown>)(
    d20Package.versionId,
    { query: inside } as unknown as PoolClient,
  );
  expect(inside).toHaveBeenCalledOnce();
  expect(outside).not.toHaveBeenCalled();
});

// Issue #101: decoded published packages are cached in process.

const SYSTEM_ID = "a0000000-0000-4000-8000-000000000001";
const BASE_ID = "a0000000-0000-4000-8000-000000000002";
const EXT = "e0000000-0000-4000-8000-00000000000a";
const EXT_V1 = "e1000000-0000-4000-8000-000000000001";
const SECRET = "0123456789abcdef0123456789abcdef";

type Published = SystemPackageV1 | ExtensionPackageV1;
type Row = { package_json: unknown; checksum: string };

function row(value: Published): Row {
  return { package_json: structuredClone(value), checksum: value.integrity.checksum };
}

/** A pool whose `system_versions` holds `published`; counts queries per version. */
function rowsPool(published: Published[]): { pool: Pool; queriesFor(versionId: string): number } {
  const query = vi.fn(async (_sql: string, params: unknown[]) => {
    const found = published.find((candidate) => candidate.versionId === params[0]);
    return { rows: found === undefined ? [] : [row(found)] };
  });
  return {
    pool: { query } as unknown as Pool,
    queriesFor: (versionId) => query.mock.calls.filter(([, params]) => params[0] === versionId).length,
  };
}

function client(rows: Row[]): { transaction: PoolClient; query: ReturnType<typeof vi.fn> } {
  const query = vi.fn().mockResolvedValue({ rows });
  return { transaction: { query } as unknown as PoolClient, query };
}

function resigned(value: SystemPackageV1, versionId: string): SystemPackageV1 {
  const { integrity: _integrity, ...unsigned } = structuredClone(value);
  return signSystemPackage({ ...unsigned, versionId });
}

function basePackage(): SystemPackageV1 {
  const compiled = compileDocument(derivedTemplateDocument(), { systemId: SYSTEM_ID, versionId: BASE_ID, semanticVersion: "1.0.0" });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
  return compiled.value;
}

function extensionPackage(base: SystemPackageV1): ExtensionPackageV1 {
  const document: ExtensionDocumentV1 = {
    schemaVersion: "2.0",
    metadata: { name: "Frost pack", description: "", language: "en" },
    expressions: [{ id: "frost_expr", context: "roll", resultType: "number", source: "d20 + fields.modifier + item.edge", fallback: 0 }],
    templates: [{
      id: "frost",
      kind: "item",
      label: "Frost",
      fields: [{ id: "edge", kind: "integer", label: "Edge", default: 3, required: true, min: 0, max: 10, step: 1 }],
      grantedActions: [{ id: "frost_hit", kind: "roll", label: "Frost hit", expressionId: "frost_expr", inputs: [], outputTemplate: "Frost {total}" }],
    }],
  };
  const compiled = compileExtensionDocument(document, base, { extensionId: EXT, versionId: EXT_V1, semanticVersion: "1.0.0" });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
  return compiled.value.package;
}

describe("published package cache", () => {
  it("reads, decodes and verifies a version once and returns the same frozen package", async () => {
    const { pool, queriesFor } = rowsPool([d20Package]);
    const load = createPostgresPublishedPackageLoader(pool, { cache: new PackageCache() });

    const first = await load(d20Package.versionId);
    const second = await load(d20Package.versionId);

    expect(first).toEqual(d20Package);
    expect(second).toBe(first);
    expect(queriesFor(d20Package.versionId)).toBe(1);
    expect(Object.isFrozen(first!.entities[0]!.fields)).toBe(true);
  });

  it("shares entries between loaders of one pool by default, but not between pools", async () => {
    const one = rowsPool([d20Package]);
    const other = rowsPool([d20Package]);
    await createPostgresPublishedPackageLoader(one.pool)(d20Package.versionId);
    await createPostgresPublishedPackageLoader(one.pool)(d20Package.versionId);
    await createPostgresPublishedPackageLoader(other.pool)(d20Package.versionId);

    expect(one.queriesFor(d20Package.versionId)).toBe(1);
    expect(other.queriesFor(d20Package.versionId)).toBe(1);
  });

  it("issues one query when concurrent first requests load the same version", async () => {
    const { pool, queriesFor } = rowsPool([d20Package]);
    const load = createPostgresPublishedPackageLoader(pool, { cache: new PackageCache() });

    const [first, second] = await Promise.all([load(d20Package.versionId), load(d20Package.versionId)]);

    expect(second).toBe(first);
    expect(queriesFor(d20Package.versionId)).toBe(1);
  });

  it("rejects a corrupt row on its first load and never caches it", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ package_json: d20Package, checksum: `sha256:${"0".repeat(64)}` }] });
    const cache = new PackageCache();
    const load = createPostgresPublishedPackageLoader({ query } as unknown as Pool, { cache });

    await expect(load(d20Package.versionId)).rejects.toBeInstanceOf(PublishedPackageCorruptError);
    await expect(load(d20Package.versionId)).rejects.toBeInstanceOf(PublishedPackageCorruptError);

    expect(query).toHaveBeenCalledTimes(2);
    expect(cache.size).toBe(0);
  });

  it("does not cache a missing version", async () => {
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [row(d20Package)] });
    const load = createPostgresPublishedPackageLoader({ query } as unknown as Pool, { cache: new PackageCache() });

    expect(await load(d20Package.versionId)).toBeNull();
    expect(await load(d20Package.versionId)).toEqual(d20Package);
  });

  it("does not fill the cache from a transaction that may roll back", async () => {
    // The transaction sees its own uncommitted row; the pool does not.
    const { pool, queriesFor } = rowsPool([]);
    const inside = client([row(d20Package)]);
    const cache = new PackageCache();
    const load = createPostgresPublishedPackageLoader(pool, { cache });

    expect(await load(d20Package.versionId, inside.transaction)).toEqual(d20Package);
    expect(cache.size).toBe(0);
    expect(await load(d20Package.versionId)).toBeNull();
    expect(queriesFor(d20Package.versionId)).toBe(1);
  });

  it("serves a committed cache entry inside a transaction without a query", async () => {
    const { pool, queriesFor } = rowsPool([d20Package]);
    const inside = client([row(d20Package)]);
    const load = createPostgresPublishedPackageLoader(pool, { cache: new PackageCache() });

    const committed = await load(d20Package.versionId);
    expect(await load(d20Package.versionId, inside.transaction)).toBe(committed);

    expect(queriesFor(d20Package.versionId)).toBe(1);
    expect(inside.query).not.toHaveBeenCalled();
  });

  it("re-reads a version after the entry or byte bound evicted it", async () => {
    const other = resigned(d20Package, "00000000-0000-4000-8000-000000000077");
    const { pool, queriesFor } = rowsPool([d20Package, other]);
    const load = createPostgresPublishedPackageLoader(pool, { cache: new PackageCache({ maxEntries: 1, maxBytes: 64 * 1024 * 1024 }) });

    await load(d20Package.versionId);
    await load(other.versionId);
    await load(d20Package.versionId);
    expect(queriesFor(d20Package.versionId)).toBe(2);
    expect(queriesFor(other.versionId)).toBe(1);

    const tooSmall = createPostgresPublishedPackageLoader(pool, { cache: new PackageCache({ maxEntries: 8, maxBytes: 1024 }) });
    expect(await tooSmall(other.versionId)).toEqual(other);
    expect(await tooSmall(other.versionId)).toEqual(other);
    expect(queriesFor(other.versionId)).toBe(3);
  });

  it("serves a version only through the codec that verified it", async () => {
    const base = basePackage();
    const extension = extensionPackage(base);
    const { pool, queriesFor } = rowsPool([base, extension]);
    const cache = new PackageCache();
    const loadExtension = createPostgresPublishedExtensionLoader(pool, { cache });
    const loadPackage = createPostgresPublishedPackageLoader(pool, { cache });

    expect((await loadExtension(EXT_V1))?.extensionId).toBe(EXT);
    await expect(loadPackage(EXT_V1)).rejects.toBeInstanceOf(PublishedPackageCorruptError);
    expect(queriesFor(EXT_V1)).toBe(2);
  });

  it("loads base and extension versions once for repeated runtime resolves", async () => {
    const base = basePackage();
    const extension = extensionPackage(base);
    const { pool, queriesFor } = rowsPool([base, extension]);
    const cache = new PackageCache();
    const runtime = createSystemRuntime({
      loadPackage: createPostgresPublishedPackageLoader(pool, { cache }),
      loadExtensionPackage: createPostgresPublishedExtensionLoader(pool, { cache }),
      authoritativeRollSecret: SECRET,
    });

    for (const extensions of [[], [{ extensionId: EXT, versionId: EXT_V1 }]]) {
      const initialized = await runtime.resolve({ versionId: BASE_ID, extensions, entityId: "character", intent: { kind: "initialize" } });
      if (!initialized.ok) throw new Error(initialized.error.message);
      for (let index = 0; index < 3; index += 1) {
        const observed = await runtime.resolve({
          versionId: BASE_ID, extensions, entityId: "character", state: initialized.value.state, intent: { kind: "observe" },
        });
        expect(observed.ok).toBe(true);
      }
      const described = await runtime.describeVersion({ versionId: BASE_ID, extensions, includeFields: true });
      expect(described.ok).toBe(true);
    }

    expect(queriesFor(BASE_ID)).toBe(1);
    expect(queriesFor(EXT_V1)).toBe(1);
  });

  it("reuses one frozen composition and still checks each extension", async () => {
    const base = basePackage();
    const extension = extensionPackage(base);
    const { pool, queriesFor } = rowsPool([base, extension]);
    const cache = new PackageCache();
    const loadEffective = createEffectivePackageLoader({
      loadPackage: createPostgresPublishedPackageLoader(pool, { cache }),
      loadExtensionPackage: createPostgresPublishedExtensionLoader(pool, { cache }),
      cache,
    });
    const refs = [{ extensionId: EXT, versionId: EXT_V1 }];

    const first = await loadEffective(BASE_ID, refs);
    const second = await loadEffective(BASE_ID, refs);
    if (!first.ok || !second.ok) throw new Error("composition failed");

    expect(second.value).toBe(first.value);
    expect(Object.isFrozen(first.value.templates)).toBe(true);
    expect(first.value.templates.map((template) => template.id)).toContain(`${EXT}:frost`);
    expect(queriesFor(BASE_ID)).toBe(1);
    expect(queriesFor(EXT_V1)).toBe(1);
    expect(await loadEffective(BASE_ID, [{ extensionId: SYSTEM_ID, versionId: EXT_V1 }])).toMatchObject({
      ok: false, error: { code: "invalid_package" },
    });
    expect(await loadEffective(BASE_ID, [{ extensionId: EXT, versionId: "e1000000-0000-4000-8000-000000000009" }])).toMatchObject({
      ok: false, error: { code: "not_found" },
    });
  });

  it("reports an unexpected load failure before answering internal", async () => {
    const failure = new Error("Connection terminated unexpectedly");
    const reportError = vi.fn();
    const loadEffective = createEffectivePackageLoader({
      loadPackage: async () => { throw failure; },
      cache: new PackageCache(),
      reportError,
    });

    expect(await loadEffective(BASE_ID, undefined)).toMatchObject({ ok: false, error: { code: "internal" } });
    expect(reportError).toHaveBeenCalledWith(failure, { operation: "runtime.loadPackage" });
  });
});
