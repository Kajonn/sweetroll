import { Value } from "@sinclair/typebox/value";
import { describe, expect, it } from "vitest";

import { createFixturePublishedPackageLoader, createSystemRuntime } from "@sweetroll/rules";
import { createDiceLaunch } from "@sweetroll/rules/dice";
import { CharacterStateV1Schema } from "@sweetroll/rules/documents";
import { d20Package } from "@sweetroll/rules/fixtures";
import { evaluate } from "@sweetroll/rules/language";
import { decodeSystemPackage } from "@sweetroll/rules/package";

describe("public entry points", () => {
  it("resolve through the package name", async () => {
    expect(decodeSystemPackage(d20Package).ok).toBe(true);
    expect(typeof evaluate).toBe("function");
    expect(createDiceLaunch(2, 7, new Date(0)).bodies).toHaveLength(2);

    const runtime = createSystemRuntime({
      loadPackage: createFixturePublishedPackageLoader([d20Package]),
      authoritativeRollSecret: "0123456789abcdef0123456789abcdef",
    });
    const created = await runtime.resolve({
      versionId: d20Package.versionId,
      entityId: "character",
      intent: { kind: "initialize" },
    });
    expect(created.ok).toBe(true);
    expect(created.ok && Value.Check(CharacterStateV1Schema, created.value.state)).toBe(true);
  });
});
