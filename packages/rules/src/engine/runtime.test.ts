import { describe, expect, expectTypeOf, it } from "vitest";

import { d20Package, d6SuccessPoolPackage, pbta2d6Package } from "../package/fixtures/index.ts";
import { createSystemRuntime } from "./runtime.ts";
import type {
  RuntimeErrorCode,
  RuntimeIntent,
  RuntimeResolution,
  RuntimeResult,
  SystemRuntime,
  VersionDescription,
} from "./runtime.ts";
import {
  allFieldDocument,
  compileRuntimePackage,
  createRuntime,
  initialize,
} from "./runtime-test-helpers.ts";

describe("SystemRuntime contract", () => {
  it("exposes the stable asynchronous resolution contract", () => {
    expectTypeOf<SystemRuntime["resolve"]>().returns.toEqualTypeOf<
      Promise<RuntimeResult<RuntimeResolution>>
    >();
    expectTypeOf<SystemRuntime["describeVersion"]>().returns.toEqualTypeOf<
      Promise<RuntimeResult<VersionDescription>>
    >();
    expectTypeOf<RuntimeErrorCode>().toEqualTypeOf<
      | "bad_request"
      | "invalid_reference"
      | "not_found"
      | "invalid_package"
      | "invalid_state"
      | "unsupported_field_value"
      | "push_unavailable"
      | "deck_empty"
      | "action_evaluation_failed"
      | "budget_exceeded"
      | "internal"
    >();
  });

  it("initializes every stored field kind and observes a complete entity projection", async () => {
    const packageValue = compileRuntimePackage(allFieldDocument());
    const runtime = createRuntime(packageValue);

    const initialized = await runtime.resolve({
      versionId: packageValue.versionId,
      entityId: "character",
      intent: {
        kind: "initialize",
        values: {
          name: "Hero",
          talents: [],
          health: { current: 10, max: 10 },
        },
      },
    });

    expect(initialized.ok).toBe(true);
    if (!initialized.ok) return;
    expect(initialized.value.state.values).toEqual({
      name: "Hero",
      modifier: 0,
      speed: 1.5,
      ready: false,
      role: null,
      talents: [],
      health: { current: 10, max: 10 },
      portrait: null,
    });
    expect(initialized.value.state.values).not.toHaveProperty("defense");
    expect(initialized.value.derivedValues).toEqual({ defense: 10 });
    expect(initialized.value.changedDefinitionIds).toEqual([]);
    expect(initialized.value.roll).toBeNull();
    expect(initialized.value.projection).toMatchObject({
      projectionVersion: "1.0",
      systemId: packageValue.systemId,
      versionId: packageValue.versionId,
      packageChecksum: packageValue.integrity.checksum,
      entityId: "character",
      entityLabel: "Character",
      completionFields: [],
      derivedValues: { defense: 10 },
      validations: [],
    });
    expect(initialized.value.projection.sheets[0]?.sections[0]?.elements).toEqual([
      { kind: "heading", id: "stats_heading", text: "Stats", level: 2 },
      {
        kind: "field",
        id: "name_element",
        fieldId: "name",
        label: "Name",
        fieldKind: "text",
        value: "Hero",
        editable: true,
        constraints: { required: true, minLength: 1, maxLength: 120 },
        validations: [],
      },
      {
        kind: "field",
        id: "modifier_element",
        fieldId: "modifier",
        label: "Modifier",
        fieldKind: "integer",
        value: 0,
        editable: true,
        constraints: { required: true, min: -10, max: 20, step: 1 },
        validations: [],
      },
      {
        kind: "field",
        id: "speed_element",
        fieldId: "speed",
        label: "Speed",
        fieldKind: "decimal",
        value: 1.5,
        editable: true,
        constraints: { required: true, min: 0, max: 10, step: 0.5 },
        validations: [],
      },
      {
        kind: "field",
        id: "ready_element",
        fieldId: "ready",
        label: "Ready",
        fieldKind: "boolean",
        value: false,
        editable: true,
        constraints: { required: true },
        validations: [],
      },
      {
        kind: "field",
        id: "role_element",
        fieldId: "role",
        label: "Role",
        fieldKind: "singleChoice",
        value: null,
        editable: true,
        constraints: { required: false, options: [{ id: "scout", label: "Scout" }] },
        validations: [],
      },
      {
        kind: "field",
        id: "talents_element",
        fieldId: "talents",
        label: "Talents",
        fieldKind: "multiChoice",
        value: [],
        editable: true,
        constraints: { required: false, options: [{ id: "keen", label: "Keen" }] },
        validations: [],
      },
      {
        kind: "resource",
        id: "health_element",
        resourceId: "health",
        label: "Health",
        value: { current: 10, max: 10 },
        min: 0,
        max: 20,
        step: 1,
        resetTo: "max",
        validations: [],
      },
      {
        kind: "field",
        id: "defense_element",
        fieldId: "defense",
        label: "Defense",
        fieldKind: "computed",
        value: 10,
        editable: false,
        constraints: {},
        validations: [],
      },
      {
        kind: "field",
        id: "portrait_element",
        fieldId: "portrait",
        label: "Portrait",
        fieldKind: "image",
        value: null,
        editable: true,
        constraints: { required: false },
        validations: [],
      },
      {
        kind: "action",
        id: "check_element",
        actionId: "check",
        label: "Check",
        actionKind: "roll",
        inputs: [
          {
            id: "bonus",
            label: "Bonus",
            valueType: "integer",
            required: false,
            default: 0,
          },
        ],
        validations: [],
      },
    ]);
    expect(JSON.stringify(initialized.value)).not.toContain('"ast"');

    const state = structuredClone(initialized.value.state);
    const before = structuredClone(state);
    const observed = await runtime.resolve({
      versionId: packageValue.versionId,
      entityId: "character",
      state,
      intent: { kind: "observe" },
    });

    expect(observed).toEqual(initialized);
    expect(state).toEqual(before);
  });

  it("keeps omitted required editable fields in completion metadata after completion", async () => {
    const document = allFieldDocument();
    document.entities[0]!.fields.push({
      kind: "text",
      id: "unlisted-name",
      label: "Unlisted name",
      required: true,
      default: "",
      minLength: 1,
      maxLength: 120,
    });
    const portrait = document.entities[0]!.fields.find((field) => field.id === "portrait")!;
    if (portrait.kind !== "image") throw new Error("Unexpected fixture");
    portrait.required = true;
    document.sheets[0]!.sections[0]!.elements = document.sheets[0]!.sections[0]!.elements.filter(
      (element) => element.id !== "portrait_element" && element.id !== "defense_element",
    );
    document.sheets.push({
      id: "second_sheet",
      label: "Second",
      targetEntityId: "character",
      sections: [
        {
          id: "second_section",
          label: "Second",
          elements: [{ kind: "field", id: "second_name", fieldId: "name" }],
        },
      ],
    });
    const packageValue = compileRuntimePackage(document);
    // The brief's hyphenated ID is injected at the loader seam; published IDs use underscores.
    const runtime = createSystemRuntime({
      loadPackage: async () => packageValue,
      authoritativeRollSecret: "0123456789abcdef0123456789abcdef",
    });
    const initialized = await initialize(runtime, packageValue);
    const projection = initialized.projection;
    expect(projection.projectionVersion).toBe("1.0");
    expect(projection.completionFields?.map((field) => field.fieldId)).toEqual(["unlisted-name"]);
    expect(projection.completionFields?.[0]).toMatchObject({
      kind: "field",
      fieldKind: "text",
      label: "Unlisted name",
      value: "",
      editable: true,
      constraints: { required: true, minLength: 1, maxLength: 120 },
      validations: [{ targetDefinitionId: "unlisted-name" }],
    });
    expect(projection.validations).toContainEqual(
      expect.objectContaining({ targetDefinitionId: "portrait" }),
    );
    const completed = await runtime.resolve({
      versionId: packageValue.versionId,
      entityId: "character",
      state: initialized.state,
      intent: { kind: "set", fieldId: "unlisted-name", value: "Hero" },
    });
    if (!completed.ok) throw new Error(completed.error.code);
    const observed = await runtime.resolve({
      versionId: packageValue.versionId,
      entityId: "character",
      state: completed.value.state,
      intent: { kind: "observe" },
    });
    if (!observed.ok) throw new Error(observed.error.code);
    expect(observed.value.projection.completionFields?.map((field) => field.fieldId)).toEqual([
      "unlisted-name",
    ]);
    expect(observed.value.projection.completionFields?.[0]).toMatchObject({ value: "Hero", validations: [] });
  });

  it.each([
    [d20Package, "ability", 12, { defense: 10 }],
    [pbta2d6Package, "move_stat", 2, { current_penalty: 0 }],
    [d6SuccessPoolPackage, "attribute", 3, { pool_size: 4 }],
  ])(
    "sets an editable field and rebuilds complete output for $name",
    async (packageValue, fieldId, value, derivedValues) => {
      const runtime = createRuntime(packageValue);
      const initialized = await initialize(runtime, packageValue);

      const result = await runtime.resolve({
        versionId: packageValue.versionId,
        entityId: "character",
        state: initialized.state,
        intent: { kind: "set", fieldId, value },
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.state.values[fieldId]).toBe(value);
      expect(result.value.derivedValues).toEqual(derivedValues);
      expect(result.value.changedDefinitionIds).toEqual([fieldId]);
      expect(result.value.roll).toBeNull();
      expect(result.value.projection.derivedValues).toEqual(derivedValues);
    },
  );

  it("rejects computed writes and preserves null-only image storage", async () => {
    const packageValue = compileRuntimePackage(allFieldDocument());
    const runtime = createRuntime(packageValue);
    const initialized = await initialize(runtime, packageValue);

    await expect(
      runtime.resolve({
        versionId: packageValue.versionId,
        entityId: "character",
        state: initialized.state,
        intent: { kind: "set", fieldId: "defense", value: 11 },
      }),
    ).resolves.toMatchObject({ ok: false, error: { code: "bad_request", definitionId: "defense" } });
    await expect(
      runtime.resolve({
        versionId: packageValue.versionId,
        entityId: "character",
        state: initialized.state,
        intent: { kind: "set", fieldId: "portrait", value: "image-key" },
      }),
    ).resolves.toEqual({
      ok: false,
      error: {
        code: "unsupported_field_value",
        message: "Image field values are not supported.",
        definitionId: "portrait",
      },
    });
  });

  it.each([
    [d20Package, "health", "down" as const, 9],
    [pbta2d6Package, "harm", "up" as const, 1],
    [d6SuccessPoolPackage, "stress", "up" as const, 1],
  ])(
    "bumps package resources by their authored step for $name",
    async (packageValue, resourceId, direction, current) => {
      const runtime = createRuntime(packageValue);
      const initialized = await initialize(runtime, packageValue);

      const result = await runtime.resolve({
        versionId: packageValue.versionId,
        entityId: "character",
        state: initialized.state,
        intent: { kind: "bump", resourceId, direction },
      });

      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.state.values[resourceId]).toMatchObject({ current });
      expect(result.value.changedDefinitionIds).toEqual([resourceId]);
    },
  );

  describe("resource amounts and direct input (design 6.3)", () => {
    const change = async (intent: RuntimeIntent, values?: Record<string, unknown>) => {
      const runtime = createRuntime(d20Package);
      const initialized = await runtime.resolve({
        versionId: d20Package.versionId,
        entityId: "character",
        intent: { kind: "initialize", ...(values === undefined ? {} : { values }) },
      });
      if (!initialized.ok) throw new Error(initialized.error.message);
      return runtime.resolve({
        versionId: d20Package.versionId,
        entityId: "character",
        state: initialized.value.state,
        intent,
      });
    };

    it("applies an amount in one command", async () => {
      const result = await change({ kind: "adjust", resourceId: "health", delta: -7 });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.state.values.health).toEqual({ current: 3, max: 10 });
      expect(result.value.changedDefinitionIds).toEqual(["health"]);
    });

    it.each([
      [-17, 0],
      [5, 10],
    ])("stops an amount of %d at the resource's bounds", async (delta, current) => {
      const result = await change(
        { kind: "adjust", resourceId: "health", delta },
        { health: { current: 8, max: 10 } },
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.state.values.health).toEqual({ current, max: 10 });
    });

    it.each([0, 0.5, Number.NaN, "3"])("rejects the amount %s", async (delta) => {
      const result = await change({ kind: "adjust", resourceId: "health", delta });
      expect(result).toMatchObject({ ok: false, error: { code: "bad_request", definitionId: "health" } });
    });

    it("raises the maximum without changing the current value", async () => {
      const result = await change({ kind: "setResource", resourceId: "health", max: 14 });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.state.values.health).toEqual({ current: 10, max: 14 });
    });

    it("lowers the current value with a lowered maximum", async () => {
      const result = await change({ kind: "setResource", resourceId: "health", max: 6 });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.state.values.health).toEqual({ current: 6, max: 6 });
    });

    it("sets current and maximum together and reports no change for equal values", async () => {
      const both = await change({ kind: "setResource", resourceId: "health", current: 2, max: 12 });
      expect(both.ok && both.value.state.values.health).toEqual({ current: 2, max: 12 });
      const same = await change({ kind: "setResource", resourceId: "health", current: 10 });
      expect(same.ok && same.value.changedDefinitionIds).toEqual([]);
    });

    it.each([[{ current: 11 }], [{ current: -1 }], [{ max: 1000 }], [{ current: 1.5 }], [{}]])(
      "rejects %j",
      async (values) => {
        const result = await change({ kind: "setResource", resourceId: "health", ...values });
        expect(result).toMatchObject({ ok: false, error: { code: "bad_request", definitionId: "health" } });
      },
    );

    it("rejects a field that is not a resource", async () => {
      const result = await change({ kind: "adjust", resourceId: "ability", delta: 1 });
      expect(result).toMatchObject({ ok: false, error: { code: "bad_request", definitionId: "ability" } });
    });
  });
});
