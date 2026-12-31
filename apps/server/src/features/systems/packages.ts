import {
  approximateBytes,
  type CachedPackage,
  createEffectivePackageLoader,
  decodePublishedExtension,
  decodePublishedPackage,
  deepFreeze,
  type EffectivePackageLoader,
  type ErrorReporter,
  type LoadContext,
  PackageCache,
  type PublishedExtensionLoader,
  type PublishedPackageLoader,
} from "@sweetroll/rules";
import type { Queryable } from "../../platform/database.ts";

// Loads published packages from PostgreSQL. A version never changes, so it is
// read, decoded and checked once per process and then shared, frozen.
//
// The cache answers only what a version contains. It never says that the
// version still exists or that someone may use it; callers ask that with
// their own query.

export type PackageLoaders = {
  loadSystem: PublishedPackageLoader;
  loadExtension: PublishedExtensionLoader;
  /** A base version with the extensions a character or campaign is built on. */
  loadEffective: EffectivePackageLoader;
};

export function createPackageLoaders(deps: {
  pool: Queryable;
  cache?: PackageCache;
  reportError?: ErrorReporter;
}): PackageLoaders {
  const { pool, cache = new PackageCache(), reportError } = deps;

  /** One kind of package: how it is read, checked and kept. */
  function loaderOf<Package extends object>(
    kind: "system" | "extension",
    decode: (versionId: string, stored: unknown, checksum: string) => Package,
    toCached: (value: Package) => CachedPackage,
  ) {
    async function read(queryable: Queryable, versionId: string): Promise<Package | null> {
      const { rows } = await queryable.query<{ package: unknown; checksum: string }>(
        `SELECT v.package, v.checksum FROM system_versions v JOIN systems s ON s.id = v.system_id
         WHERE v.id = $1 AND s.kind = $2`,
        [versionId, kind],
      );
      const row = rows[0];
      return row === undefined ? null : deepFreeze(decode(versionId, row.package, row.checksum));
    }

    return async (versionId: string, context?: LoadContext): Promise<Package | null> => {
      const key = `${kind}:${versionId}`;
      const cached = cache.get(key);
      if (cached !== undefined) return cached.value as Package;
      // A transaction may see a version that is never committed, so what it
      // reads is not kept.
      if (context !== undefined) return read(context as Queryable, versionId);
      return cache.shared(key, async () => {
        const value = await read(pool, versionId);
        if (value !== null) cache.set(key, toCached(value), approximateBytes(value));
        return value;
      });
    };
  }

  const loadSystem: PublishedPackageLoader = loaderOf("system", decodePublishedPackage, (value) => ({
    kind: "system",
    value,
  }));
  const loadExtension: PublishedExtensionLoader = loaderOf(
    "extension",
    decodePublishedExtension,
    (value) => ({ kind: "extension", value }),
  );
  return {
    loadSystem,
    loadExtension,
    loadEffective: createEffectivePackageLoader({
      loadPackage: loadSystem,
      loadExtensionPackage: loadExtension,
      cache,
      ...(reportError && { reportError }),
    }),
  };
}
