import { DEFAULT_PACKAGE_CACHE_SETTINGS } from "../../../platform/config.js";
import { Buffer } from "node:buffer";

import type { ExtensionPackageV1, SystemPackageV1 } from "../package/schema/index.js";

// In-process cache of decoded, verified published packages (issue #101,
// design 11.5 "Runtime resolution").
//
// A `system_versions` row never changes after insertion (unique checksum and
// the `system_versions_immutable` trigger), so a package decoded and verified
// once may be reused for every later request instead of reading and decoding
// up to `PACKAGE_LIMITS.encodedBytes` again. The rules the loaders follow:
//
// - The cache answers only "what does version X contain". It is never an
//   existence or authorization check: a cached version whose system was later
//   deleted stays cached until it is evicted. Callers authorize version use
//   with their own queries (`authorizeVersionUse`, `authorizeExtensionUse`,
//   upgrade-target listings) or read IDs from rows whose foreign keys keep
//   the version alive (`ON DELETE RESTRICT`).
// - Only rows read outside a transaction fill the cache, so every entry is a
//   committed row. A read through a caller's transaction may see that
//   transaction's own uncommitted insert, or one that later rolls back; it is
//   decoded and returned but never stored. Cache hits are fine inside a
//   transaction because an entry is committed, immutable content.
// - Missing and corrupt rows are never cached. A corrupt row is rejected on
//   every load, exactly as before.
// - Cached values are shared between requests and deep-frozen. Callers must
//   not mutate a loaded package; a write to one throws a TypeError (ES
//   modules are strict) instead of silently changing other requests' rules.
//
// Composed (effective) packages of a base plus extensions are cached in the
// same LRU under a key made of the component checksums. A checksum is a
// SHA-256 over the canonical package, which includes its version and
// extension IDs, so such an entry is content-addressed: it can only be
// reached after its components were loaded through the loaders above.
//
// The bounds are approximate: an entry's size is the UTF-8 length of its JSON
// encoding (in-memory objects take a small multiple of that), and a composed
// package is charged for its base and extensions because it keeps them alive
// even after their own entries are evicted.

export type PackageCacheLimits = {
  /** Maximum number of cached packages and compositions. */
  readonly maxEntries: number;
  /** Maximum total approximate size (UTF-8 JSON bytes) of the cached values. */
  readonly maxBytes: number;
};

/**
 * Defaults for the shared process cache: room for six packages at the 5 MiB
 * limit, or many ordinary ones, while keeping the worst-case heap use (a few
 * times the JSON size) modest for a single small server. A value larger than
 * `maxBytes` is returned to its caller but not cached. Deployments override
 * them with SWEETROLL_PACKAGE_CACHE_MAX_ENTRIES and _MAX_BYTES (issue #112).
 */
export const PACKAGE_CACHE_LIMITS: PackageCacheLimits = DEFAULT_PACKAGE_CACHE_SETTINGS;

export type CachedPackage =
  | { kind: "system"; value: SystemPackageV1 }
  | { kind: "extension"; value: ExtensionPackageV1 }
  | { kind: "composition"; value: SystemPackageV1 };

type Entry = { cached: CachedPackage; bytes: number };

/** A small LRU bounded by entry count and approximate bytes. */
export class PackageCache {
  readonly #entries = new Map<string, Entry>();
  readonly #pending = new Map<string, Promise<unknown>>();
  #bytes = 0;

  #limits: PackageCacheLimits;

  constructor(limits: PackageCacheLimits = PACKAGE_CACHE_LIMITS) {
    this.#limits = Object.freeze({ ...limits });
  }

  get limits(): PackageCacheLimits {
    return this.#limits;
  }

  /**
   * Replaces the limits, for example from configuration at startup, and
   * evicts least recently used entries until the cache fits them.
   */
  configure(limits: PackageCacheLimits): void {
    this.#limits = Object.freeze({ ...limits });
    this.#evictToLimits();
  }

  get size(): number {
    return this.#entries.size;
  }

  /** Approximate size of the cached values in UTF-8 JSON bytes. */
  get bytes(): number {
    return this.#bytes;
  }

  get(key: string): CachedPackage | undefined {
    const entry = this.#entries.get(key);
    if (entry === undefined) return undefined;
    // Map iteration follows insertion order; re-inserting marks it recent.
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    return entry.cached;
  }

  set(key: string, cached: CachedPackage, bytes: number): void {
    this.delete(key);
    if (bytes > this.limits.maxBytes || this.limits.maxEntries < 1) return;
    this.#entries.set(key, { cached, bytes });
    this.#bytes += bytes;
    this.#evictToLimits();
  }

  #evictToLimits(): void {
    while (this.#entries.size > this.#limits.maxEntries || this.#bytes > this.#limits.maxBytes) {
      const oldest = this.#entries.keys().next();
      if (oldest.done === true) break;
      this.delete(oldest.value);
    }
  }

  delete(key: string): void {
    const entry = this.#entries.get(key);
    if (entry === undefined) return;
    this.#entries.delete(key);
    this.#bytes -= entry.bytes;
  }

  clear(): void {
    this.#entries.clear();
    this.#bytes = 0;
  }

  /**
   * Shares one in-flight load per key, so concurrent first requests for the
   * same version read and decode it once. Only for loads outside a
   * transaction: a transaction must never wait for another connection.
   */
  shared<T>(key: string, load: () => Promise<T>): Promise<T> {
    const pending = this.#pending.get(key);
    if (pending !== undefined) return pending as Promise<T>;
    const started = load().finally(() => this.#pending.delete(key));
    this.#pending.set(key, started);
    return started;
  }
}

/** The process-wide cache used by the PostgreSQL and composition loaders. */
export const sharedPackageCache = new PackageCache();

const approximateSizes = new WeakMap<object, number>();

/** Approximate size of a frozen package in UTF-8 JSON bytes, computed once. */
export function approximateBytes(value: object): number {
  const known = approximateSizes.get(value);
  if (known !== undefined) return known;
  const bytes = Buffer.byteLength(JSON.stringify(value), "utf8");
  if (Object.isFrozen(value)) approximateSizes.set(value, bytes);
  return bytes;
}

/**
 * Freezes a decoded package and everything it contains. Stops at objects
 * that are already frozen: only this function freezes package data, and it
 * always freezes deeply, so a frozen object's children are frozen too.
 */
export function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}
