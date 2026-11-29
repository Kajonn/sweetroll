import type { Pool, PoolClient } from "pg";

import type { VersionId } from "../../runtime.js";
import { decodeSystemPackage } from "../package/codec.js";
import { decodeExtensionPackage } from "../package/extension.js";
import type { ExtensionPackageV1, SystemPackageV1 } from "../package/schema/index.js";
import {
  approximateBytes,
  deepFreeze,
  sharedPackageCache,
  type CachedPackage,
  type PackageCache,
} from "./package-cache.js";

// Published packages are immutable, so the PostgreSQL loaders keep decoded
// and verified packages in an in-process cache (issue #101; the rules are in
// package-cache.ts). Every loader returns a deep-frozen package that callers
// must not mutate; the fixture loaders freeze theirs too, so tests catch a
// mutation the same way production would.

export type PublishedPackageLoader = (
  versionId: VersionId,
  transaction?: PoolClient,
) => Promise<SystemPackageV1 | null>;

export class PublishedPackageCorruptError extends Error {
  readonly code = "published_package_corrupt";

  constructor(readonly versionId: VersionId) {
    super(`Published package ${versionId} is corrupt.`);
    this.name = "PublishedPackageCorruptError";
  }
}

type PublishedPackageRow = {
  package_json: unknown;
  checksum: string;
};

export type PostgresPackageLoaderOptions = {
  /** Defaults to the process-wide cache that all PostgreSQL loaders share. */
  cache?: PackageCache;
};

export function createPostgresPublishedPackageLoader(
  pool: Pool,
  options: PostgresPackageLoaderOptions = {},
): PublishedPackageLoader {
  const load = cachedRowLoader(pool, options.cache ?? sharedPackageCache, "system", (versionId, row) => ({
    kind: "system",
    value: decodePublishedPackage(versionId, row.package_json, row.checksum),
  }));
  return async (versionId, transaction) => {
    const loaded = await load(versionId, transaction);
    return loaded?.kind === "system" ? loaded.value : null;
  };
}

export function createFixturePublishedPackageLoader(
  packages: readonly SystemPackageV1[],
): PublishedPackageLoader {
  return async (versionId) => {
    const packageValue = packages.find(
      (candidate) => candidate.versionId === versionId,
    );
    if (packageValue === undefined) return null;

    return deepFreeze(decodePublishedPackage(
      versionId,
      packageValue,
      packageValue.integrity.checksum,
    ));
  };
}

function decodePublishedPackage(
  versionId: VersionId,
  packageJson: unknown,
  rowChecksum: string,
): SystemPackageV1 {
  const decoded = decodeSystemPackage(packageJson);
  if (!decoded.ok || decoded.value.integrity.checksum !== rowChecksum) {
    throw new PublishedPackageCorruptError(versionId);
  }
  return decoded.value;
}

// System extensions (design 6.8): published extension packages share
// `system_versions` and are decoded with the extension codec.
export type PublishedExtensionLoader = (
  versionId: VersionId,
  transaction?: PoolClient,
) => Promise<ExtensionPackageV1 | null>;

export function createPostgresPublishedExtensionLoader(
  pool: Pool,
  options: PostgresPackageLoaderOptions = {},
): PublishedExtensionLoader {
  const load = cachedRowLoader(pool, options.cache ?? sharedPackageCache, "extension", (versionId, row) => {
    const decoded = decodeExtensionPackage(row.package_json);
    if (!decoded.ok || decoded.value.integrity.checksum !== row.checksum || decoded.value.versionId !== versionId) {
      throw new PublishedPackageCorruptError(versionId);
    }
    return { kind: "extension", value: decoded.value };
  });
  return async (versionId, transaction) => {
    const loaded = await load(versionId, transaction);
    return loaded?.kind === "extension" ? loaded.value : null;
  };
}

export function createFixturePublishedExtensionLoader(
  packages: readonly ExtensionPackageV1[],
): PublishedExtensionLoader {
  return async (versionId) => {
    const found = packages.find((candidate) => candidate.versionId === versionId);
    if (found === undefined) return null;
    const decoded = decodeExtensionPackage(found);
    if (!decoded.ok) throw new PublishedPackageCorruptError(versionId);
    return deepFreeze(decoded.value);
  };
}

// Cache keys name the pool, so two databases in one process (tests) never
// share entries, and the codec, so a version is only served by the codec
// that verified it.
const poolScopes = new WeakMap<object, number>();
let nextPoolScope = 1;

function poolScope(pool: Pool): number {
  let scope = poolScopes.get(pool);
  if (scope === undefined) {
    scope = nextPoolScope++;
    poolScopes.set(pool, scope);
  }
  return scope;
}

function cachedRowLoader(
  pool: Pool,
  cache: PackageCache,
  kind: "system" | "extension",
  decode: (versionId: VersionId, row: PublishedPackageRow) => CachedPackage,
): (versionId: VersionId, transaction: PoolClient | undefined) => Promise<CachedPackage | null> {
  const scope = poolScope(pool);
  // Size, schema, structure and checksum are verified here, on the first
  // load only; a cache hit returns the already verified value.
  const read = async (runner: Pool | PoolClient, versionId: VersionId): Promise<CachedPackage | null> => {
    const result = await runner.query<PublishedPackageRow>(
      `SELECT package_json, checksum
         FROM system_versions
        WHERE id = $1`,
      [versionId],
    );
    const row = result.rows[0];
    if (row === undefined) return null;
    const decoded = decode(versionId, row);
    deepFreeze(decoded.value);
    return decoded;
  };

  return async (versionId, transaction) => {
    const key = `${kind}:${scope}:${versionId}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    // A transaction may see its own uncommitted insert, or roll back later:
    // read through it (never borrowing a second connection) but do not fill
    // the cache. Only committed reads through the pool are stored.
    if (transaction !== undefined) return read(transaction, versionId);
    return cache.shared(key, async () => {
      const loaded = await read(pool, versionId);
      if (loaded !== null) cache.set(key, loaded, approximateBytes(loaded.value));
      return loaded;
    });
  };
}
