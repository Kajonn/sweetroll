import { describe, expect, it } from "vitest";

import { d20Package } from "../package/fixtures/d20.js";
import type { SystemPackageV1 } from "../package/schema/index.js";
import { approximateBytes, deepFreeze, PACKAGE_CACHE_LIMITS, PackageCache } from "./package-cache.js";

function entry(versionId: string): { kind: "system"; value: SystemPackageV1 } {
  return { kind: "system", value: { ...d20Package, versionId } };
}

describe("package cache bounds", () => {
  it("applies configured limits and evicts down to them (issue #112)", () => {
    const cache = new PackageCache();
    expect(cache.limits).toEqual(PACKAGE_CACHE_LIMITS);
    for (const id of ["a", "b", "c"]) cache.set(id, entry(id), 40);
    cache.get("a");
    cache.configure({ maxEntries: 2, maxBytes: 1_000 });
    expect(cache.limits).toEqual({ maxEntries: 2, maxBytes: 1_000 });
    expect(cache.get("b")).toBeUndefined();
    expect(cache.size).toBe(2);
    cache.configure({ maxEntries: 10, maxBytes: 40 });
    expect(cache.size).toBe(1);
    expect(cache.bytes).toBe(40);
    cache.configure({ maxEntries: 0, maxBytes: 1_000 });
    expect(cache.size).toBe(0);
    cache.set("d", entry("d"), 1);
    expect(cache.get("d")).toBeUndefined();
  });

  it("evicts the least recently used entry beyond the entry limit", () => {
    const cache = new PackageCache({ maxEntries: 2, maxBytes: 1_000 });
    cache.set("a", entry("a"), 10);
    cache.set("b", entry("b"), 10);
    expect(cache.get("a")?.value.versionId).toBe("a");
    cache.set("c", entry("c"), 10);

    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")?.value.versionId).toBe("a");
    expect(cache.get("c")?.value.versionId).toBe("c");
    expect(cache.size).toBe(2);
    expect(cache.bytes).toBe(20);
  });

  it("evicts old entries beyond the byte limit and skips values larger than it", () => {
    const cache = new PackageCache({ maxEntries: 10, maxBytes: 100 });
    cache.set("a", entry("a"), 40);
    cache.set("b", entry("b"), 40);
    cache.set("c", entry("c"), 40);
    expect(cache.get("a")).toBeUndefined();
    expect(cache.bytes).toBe(80);

    cache.set("huge", entry("huge"), 101);
    expect(cache.get("huge")).toBeUndefined();
    expect(cache.size).toBe(2);

    cache.set("b", entry("b"), 10);
    expect(cache.bytes).toBe(50);
    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.bytes).toBe(0);
  });

  it("documents generous but finite defaults", () => {
    expect(PACKAGE_CACHE_LIMITS.maxEntries).toBeGreaterThan(0);
    expect(PACKAGE_CACHE_LIMITS.maxBytes).toBeGreaterThanOrEqual(5 * 1024 * 1024);
  });

  it("shares one in-flight load per key and forgets it once settled", async () => {
    const cache = new PackageCache();
    let calls = 0;
    const load = async () => {
      calls += 1;
      await Promise.resolve();
      return calls;
    };
    const [first, second] = await Promise.all([cache.shared("k", load), cache.shared("k", load)]);
    expect([first, second, calls]).toEqual([1, 1, 1]);
    expect(await cache.shared("k", load)).toBe(2);

    const failing = cache.shared("f", async () => { throw new Error("boom"); });
    await expect(failing).rejects.toThrow("boom");
    expect(await cache.shared("f", load)).toBe(3);
  });
});

describe("deepFreeze", () => {
  it("freezes nested package data so shared packages cannot be changed", () => {
    const value = deepFreeze(structuredClone(d20Package));
    expect(Object.isFrozen(value.entities[0]!.fields)).toBe(true);
    expect(() => {
      (value.entities[0]!.fields as unknown[]).push({});
    }).toThrow(TypeError);
    expect(() => {
      (value.integrity as { checksum: string }).checksum = "changed";
    }).toThrow(TypeError);
    expect(approximateBytes(value)).toBe(Buffer.byteLength(JSON.stringify(d20Package), "utf8"));
  });
});
