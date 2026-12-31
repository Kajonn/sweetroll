import { describe, expect, it } from "vitest";

import { d20Package, d6SuccessPoolPackage, pbta2d6Package } from "../package/fixtures/index.ts";
import { validDocument } from "../package/schema/test-values.ts";
import {
  PublishedPackageCorruptError,
  createFixturePublishedPackageLoader,
  decodePublishedPackage,
} from "./package-loader.ts";
import { createSystemRuntime } from "./runtime.ts";
import { captureCorruption, compileRuntimePackage, createRuntime } from "./runtime-test-helpers.ts";

describe("SystemRuntime.describeVersion", () => {
  it("describes the reference entity IDs and labels for every reference system", async () => {
    for (const packageValue of [d20Package, d6SuccessPoolPackage, pbta2d6Package]) {
      const runtime = createRuntime(packageValue);
      const described = await runtime.describeVersion({ versionId: packageValue.versionId });

      expect(described.ok).toBe(true);
      if (!described.ok) return;
      expect(described.value).toEqual({
        versionId: packageValue.versionId,
        packageChecksum: packageValue.integrity.checksum,
        entities: [{ id: "character", label: "Character", kind: "playable" }],
      });
    }
  });

  it("preserves npc entity kinds from the package", async () => {
    const document = validDocument();
    document.entities.push({ id: "goblin", label: "Goblin", fields: [], kind: "npc" });
    const packageValue = compileRuntimePackage(document);
    const runtime = createRuntime(packageValue);
    const described = await runtime.describeVersion({ versionId: packageValue.versionId });
    expect(described.ok).toBe(true);
    if (!described.ok) return;
    expect(described.value.entities).toEqual([
      { id: "character", label: "Character", kind: "playable" },
      { id: "goblin", label: "Goblin", kind: "npc" },
    ]);
  });

  it("creates an npc entity only for a campaign, not as a standalone character", async () => {
    const document = validDocument();
    document.entities.push({ id: "goblin", label: "Goblin", fields: [], kind: "npc" });
    const packageValue = compileRuntimePackage(document);
    const runtime = createRuntime(packageValue);
    const scope = { versionId: packageValue.versionId, entityId: "goblin" };
    await expect(
      runtime.resolve({ ...scope, intent: { kind: "initialize", standalone: true } }),
    ).resolves.toMatchObject({ ok: false, error: { code: "bad_request" } });
    await expect(runtime.resolve({ ...scope, intent: { kind: "initialize" } })).resolves.toMatchObject({
      ok: true,
    });
    await expect(
      runtime.resolve({
        versionId: packageValue.versionId,
        entityId: "character",
        intent: { kind: "initialize", standalone: true },
      }),
    ).resolves.toMatchObject({ ok: true });
  });

  it("shares the package loading and corruption checks with resolve", async () => {
    const runtime = createSystemRuntime({
      loadPackage: async () => d20Package,
      authoritativeRollSecret: "0123456789abcdef0123456789abcdef",
    });
    const mismatched = await runtime.describeVersion({ versionId: "00000000-0000-4000-8000-000000000099" });
    expect(mismatched).toMatchObject({ ok: false, error: { code: "invalid_package" } });

    const missing = createSystemRuntime({
      loadPackage: async () => null,
      authoritativeRollSecret: "0123456789abcdef0123456789abcdef",
    });
    await expect(
      missing.describeVersion({ versionId: "00000000-0000-4000-8000-000000000099" }),
    ).resolves.toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });

    const corrupt = createSystemRuntime({
      loadPackage: async () => {
        throw new PublishedPackageCorruptError("00000000-0000-4000-8000-000000000099");
      },
      authoritativeRollSecret: "0123456789abcdef0123456789abcdef",
    });
    await expect(
      corrupt.describeVersion({ versionId: "00000000-0000-4000-8000-000000000099" }),
    ).resolves.toMatchObject({ ok: false, error: { code: "invalid_package" } });
  });
});

describe("published package loaders", () => {
  it("loads fixture packages by exact version and returns null for absence", async () => {
    const loadPackage = createFixturePublishedPackageLoader([d20Package]);

    expect(await loadPackage(d20Package.versionId)).toEqual(d20Package);
    expect(await loadPackage("missing")).toBeNull();
  });

  it("decodes stored package JSON that matches its checksum", () => {
    expect(decodePublishedPackage(d20Package.versionId, d20Package, d20Package.integrity.checksum)).toEqual(
      d20Package,
    );
  });

  it("throws typed corruption without package JSON for a malformed row", () => {
    const malformedPackage = { versionId: d20Package.versionId, privateValue: "do-not-leak" };

    const error = captureCorruption(() =>
      decodePublishedPackage(d20Package.versionId, malformedPackage, d20Package.integrity.checksum),
    );

    expect(error).toMatchObject({ code: "published_package_corrupt", versionId: d20Package.versionId });
    expect(JSON.stringify(error)).not.toContain("do-not-leak");
  });

  it("throws typed corruption when the stored checksum differs from the package", () => {
    const storedChecksum = `sha256:${"0".repeat(64)}`;

    const error = captureCorruption(() =>
      decodePublishedPackage(d20Package.versionId, d20Package, storedChecksum),
    );

    expect(error).toMatchObject({ code: "published_package_corrupt", versionId: d20Package.versionId });
    expect(JSON.stringify(error)).not.toContain(JSON.stringify(d20Package));
  });
});
