import { describe, expect, it } from "vitest";

import { signSystemPackage } from "../package/canonical.ts";
import { d20Document, d20Package, d6SuccessPoolPackage, pbta2d6Package } from "../package/fixtures/index.ts";
import { validDocument } from "../package/schema/test-values.ts";
import { PublishedPackageCorruptError } from "./package-loader.ts";
import { createSystemRuntime } from "./runtime.ts";
import type { RuntimeResolution } from "./runtime.ts";
import { compileRuntimePackage, createRuntime, initialize } from "./runtime-test-helpers.ts";

describe("SystemRuntime contract", () => {
  it("rejects resource bumps beyond current bounds instead of clamping", async () => {
    const runtime = createRuntime(pbta2d6Package);
    const initialized = await initialize(runtime, pbta2d6Package);

    const result = await runtime.resolve({
      versionId: pbta2d6Package.versionId,
      entityId: "character",
      state: initialized.state,
      intent: { kind: "bump", resourceId: "harm", direction: "down" },
    });

    expect(result).toMatchObject({ ok: false, error: { code: "bad_request", definitionId: "harm" } });
  });

  it.each([
    [d20Package, "check", { bonus: 2 }, "Result: "],
    [pbta2d6Package, "make_move", { forward: 1 }, "Result: "],
    [d6SuccessPoolPackage, "test_pool", { bonus_dice: 1 }, "Successes: "],
  ])(
    "executes deterministic roll actions without mutating state for $name",
    async (packageValue, actionId, inputs, outputPrefix) => {
      const runtime = createRuntime(packageValue);
      const initialized = await initialize(runtime, packageValue);
      const state = structuredClone(initialized.state);
      const before = structuredClone(state);
      const request = {
        versionId: packageValue.versionId,
        entityId: "character",
        state,
        intent: { kind: "action" as const, actionId, inputs, executionId: "exec-a" },
      };

      const first = await runtime.resolve(request);
      const replay = await runtime.resolve(request);

      expect(first).toEqual(replay);
      expect(first.ok).toBe(true);
      if (!first.ok) return;
      expect(first.value.state).toEqual(before);
      expect(state).toEqual(before);
      expect(first.value.changedDefinitionIds).toEqual([]);
      expect(first.value.roll).toMatchObject({ actionId, output: expect.stringMatching(`^${outputPrefix}`) });
      expect(first.value.roll?.dice.length).toBeGreaterThan(0);
    },
  );

  it.each([-3, -2.5])(
    "rejects invalid pool count with bonus %s instead of reporting fallback as a roll",
    async (bonus) => {
      const pkg = structuredClone(d6SuccessPoolPackage);
      const action = pkg.actions.find((a) => a.id === "test_pool");
      if (action?.kind !== "roll") throw new Error("roll missing");
      action.inputs[0]!.valueType = "decimal";
      const runtime = createRuntime(signSystemPackage(pkg));
      const initialized = await initialize(runtime, pkg);
      const state = structuredClone(initialized.state);
      const result = await runtime.resolve({
        versionId: pkg.versionId,
        entityId: "character",
        state,
        intent: {
          kind: "action",
          actionId: "test_pool",
          inputs: { bonus_dice: bonus },
          executionId: "invalid-pool",
        },
      });
      expect(result).toMatchObject({
        ok: false,
        error: {
          code: "action_evaluation_failed",
          definitionId: "test_pool",
          actionDiagnostics: [
            {
              code: "arithmetic_failure",
              actionId: "test_pool",
              expressionId: "pool_roll_expr",
              message: expect.stringContaining("number of dice must be a whole number"),
            },
          ],
        },
      });
      expect(state).toEqual(initialized.state);
    },
  );

  it.each(["partial division", "invalid die size"])(
    "rejects %s without returning fallback or partial dice",
    async (mode) => {
      const pkg = structuredClone(d6SuccessPoolPackage);
      const expression = pkg.expressions.find((e) => e.id === "pool_roll_expr")!;
      expression.ast =
        mode === "invalid die size"
          ? {
              kind: "pool",
              source: {
                kind: "dice",
                count: { kind: "numberLiteral", value: 1 },
                sides: { kind: "numberLiteral", value: 0 },
              },
              modifiers: [],
            }
          : {
              kind: "binary",
              operator: "+",
              left: {
                kind: "pool",
                source: {
                  kind: "dice",
                  count: { kind: "numberLiteral", value: 1 },
                  sides: { kind: "numberLiteral", value: 6 },
                },
                modifiers: [],
              },
              right: {
                kind: "binary",
                operator: "/",
                left: { kind: "numberLiteral", value: 1 },
                right: { kind: "numberLiteral", value: 0 },
              },
            };
      const runtime = createRuntime(signSystemPackage(pkg));
      const initialized = await initialize(runtime, pkg);
      const result = await runtime.resolve({
        versionId: pkg.versionId,
        entityId: "character",
        state: initialized.state,
        intent: { kind: "action", actionId: "test_pool", inputs: {}, executionId: "pool-failure" },
      });
      expect(result).toMatchObject({
        ok: false,
        error: {
          code: "action_evaluation_failed",
          actionDiagnostics: [
            { actionId: "test_pool", expressionId: "pool_roll_expr", code: "arithmetic_failure" },
          ],
        },
      });
      expect(result).not.toHaveProperty("value");
    },
  );

  it("retains a legal zero-sized pool", async () => {
    const runtime = createRuntime(d6SuccessPoolPackage);
    const initialized = await initialize(runtime, d6SuccessPoolPackage);
    const result = await runtime.resolve({
      versionId: d6SuccessPoolPackage.versionId,
      entityId: "character",
      state: initialized.state,
      intent: { kind: "action", actionId: "test_pool", inputs: { bonus_dice: -2 }, executionId: "zero-pool" },
    });
    expect(result).toMatchObject({ ok: true, value: { roll: { total: 0, dice: [] } } });
  });

  it("returns normalized scoped bindings and changes dice for a different execution ID", async () => {
    const runtime = createRuntime(d6SuccessPoolPackage);
    const initialized = await initialize(runtime, d6SuccessPoolPackage);
    const execute = (executionId: string) =>
      runtime.resolve({
        versionId: d6SuccessPoolPackage.versionId,
        entityId: "character",
        state: initialized.state,
        intent: { kind: "action", actionId: "test_pool", inputs: { bonus_dice: 6 }, executionId },
      });

    const a = await execute("exec-a");
    const b = await execute("exec-b");

    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.value.roll).toMatchObject({
      actionId: "test_pool",
      expression: "countSuccesses(dice(fields.attribute + fields.skill + inputs.bonus_dice, 6), 6)",
      dice: [4, 4, 3, 5, 3, 4, 6, 3].map((value) => ({ sides: 6, value, kept: true })),
      bindings: [
        { scope: "fields", definitionId: "attribute", value: 1 },
        { scope: "fields", definitionId: "skill", value: 1 },
        { scope: "inputs", definitionId: "bonus_dice", value: 6 },
      ],
      total: 1,
      output: "Successes: 1",
      audience: "owner_only",
    });
    expect(a.value.roll?.dice).not.toEqual(b.value.roll?.dice);
  });

  it.each([
    ["dice count", d6SuccessPoolPackage, "test_pool", { bonus_dice: 1 }, { dicePerRoll: 2 }],
    ["sides per die", d20Package, "check", { bonus: 0 }, { sidesPerDie: 6 }],
  ])(
    "returns budget_exceeded without a partial roll when the effective %s limit is exhausted",
    async (_limit, compiled, actionId, inputs, limit) => {
      const { integrity: _integrity, ...unsigned } = compiled;
      const packageValue = signSystemPackage({
        ...unsigned,
        effectiveLimits: { ...compiled.effectiveLimits, ...limit },
      });
      const runtime = createRuntime(packageValue);
      const initialized = await initialize(runtime, packageValue);

      const result = await runtime.resolve({
        versionId: packageValue.versionId,
        entityId: "character",
        state: initialized.state,
        intent: { kind: "action", actionId, inputs, executionId: "exec-limit" },
      });

      expect(result).toEqual({
        ok: false,
        error: { code: "budget_exceeded", message: "This takes more dice or more steps than are allowed." },
      });
    },
  );

  it("validates action ownership and typed inputs", async () => {
    const runtime = createRuntime(d20Package);
    const initialized = await initialize(runtime, d20Package);
    const execute = (actionId: string, inputs: Record<string, unknown>) =>
      runtime.resolve({
        versionId: d20Package.versionId,
        entityId: "character",
        state: initialized.state,
        intent: { kind: "action", actionId, inputs, executionId: "exec-a" },
      });

    await expect(execute("check", { bonus: "two" })).resolves.toMatchObject({
      ok: false,
      error: { code: "bad_request", definitionId: "bonus" },
    });
    await expect(execute("check", { bonus: 1, extra: 2 })).resolves.toMatchObject({
      ok: false,
      error: { code: "bad_request", definitionId: "extra" },
    });
    await expect(execute("heal", {})).resolves.toMatchObject({
      ok: false,
      error: { code: "bad_request", definitionId: "heal" },
    });
  });

  it("executes owned resource delta and reset actions without a roll", async () => {
    const document = structuredClone(d20Document);
    document.sheets[0]!.sections[2]!.elements.push(
      { kind: "action", id: "damage_element", actionId: "damage" },
      { kind: "action", id: "heal_element", actionId: "heal" },
    );
    document.actions.push({
      kind: "resourceBump",
      id: "rest",
      label: "Rest",
      resourceId: "health",
      operation: { kind: "reset" },
    });
    document.sheets[0]!.sections[2]!.elements.push({ kind: "action", id: "rest_element", actionId: "rest" });
    const packageValue = compileRuntimePackage(document);
    const runtime = createRuntime(packageValue);
    const initialized = await initialize(runtime, packageValue);
    const execute = (state: RuntimeResolution["state"], actionId: string) =>
      runtime.resolve({
        versionId: packageValue.versionId,
        entityId: "character",
        state,
        intent: { kind: "action", actionId, inputs: {}, executionId: `exec-${actionId}` },
      });

    const damaged = await execute(initialized.state, "damage");
    expect(damaged.ok).toBe(true);
    if (!damaged.ok) return;
    expect(damaged.value.state.values.health).toEqual({ current: 9, max: 10 });
    expect(damaged.value.changedDefinitionIds).toEqual(["health"]);
    expect(damaged.value.roll).toBeNull();

    const reset = await execute(damaged.value.state, "rest");
    expect(reset.ok).toBe(true);
    if (!reset.ok) return;
    expect(reset.value.state.values.health).toEqual({ current: 10, max: 10 });
    expect(reset.value.changedDefinitionIds).toEqual(["health"]);
    expect(reset.value.roll).toBeNull();
  });

  it.each([
    ["unknown IDs", { extra: true }],
    ["computed values", { defense: 10 }],
    ["non-finite numbers", { modifier: Number.POSITIVE_INFINITY }],
    ["off-step numbers", { speed: 1.25 }],
    ["invalid option IDs", { role: "mage" }],
    ["duplicate multi-choice IDs", { talents: ["keen", "keen"] }],
    ["resource current above max", { health: { current: 7, max: 6 } }],
  ])("rejects %s in stored state", async (_name, replacement) => {
    const packageValue = compileRuntimePackage(validDocument());
    const runtime = createRuntime(packageValue);
    const initialized = await initialize(runtime, packageValue);
    const state = structuredClone(initialized.state);
    Object.assign(state.values, replacement);

    const result = await runtime.resolve({
      versionId: packageValue.versionId,
      entityId: "character",
      state,
      intent: { kind: "observe" },
    });

    expect(result).toMatchObject({ ok: false, error: { code: "invalid_state" } });
  });

  it("rejects unknown runtime-state envelope properties", async () => {
    const packageValue = compileRuntimePackage(validDocument());
    const runtime = createRuntime(packageValue);
    const initialized = await initialize(runtime, packageValue);

    const result = await runtime.resolve({
      versionId: packageValue.versionId,
      entityId: "character",
      state: { ...initialized.state, extra: true } as never,
      intent: { kind: "observe" },
    });

    expect(result).toMatchObject({ ok: false, error: { code: "invalid_state" } });
  });

  it("rejects non-null image initialization without inventing image storage", async () => {
    const packageValue = compileRuntimePackage(validDocument());
    const result = await createRuntime(packageValue).resolve({
      versionId: packageValue.versionId,
      entityId: "character",
      intent: { kind: "initialize", values: { portrait: "https://example.test/hero.png" } },
    });

    expect(result).toEqual({
      ok: false,
      error: {
        code: "unsupported_field_value",
        message: "Image field values are not supported.",
        definitionId: "portrait",
      },
    });
  });

  it("returns authored validations, including when arithmetic uses its fallback", async () => {
    const document = validDocument();
    document.expressions.find((expression) => expression.id === "health_valid_expr")!.source =
      "fields.health / fields.modifier > 0";
    const packageValue = compileRuntimePackage(document);

    const resolution = await createRuntime(packageValue).resolve({
      versionId: packageValue.versionId,
      entityId: "character",
      intent: { kind: "initialize", values: { name: "Hero" } },
    });

    expect(resolution.ok).toBe(true);
    if (!resolution.ok) return;
    expect(resolution.value.validations).toEqual([
      {
        validationId: "health_valid",
        severity: "error",
        message: "Health must be non-negative",
        targetDefinitionId: "health",
      },
      {
        validationId: "health_warning",
        severity: "warning",
        message: "Health is low",
        targetDefinitionId: "health",
      },
    ]);
    expect(resolution.value.projection.sheets[0]?.sections[0]?.elements[2]).toMatchObject({
      kind: "resource",
      validations: resolution.value.validations,
    });
  });

  it("reports missing required text, choice, and image values without rejecting state", async () => {
    const document = validDocument();
    const entity = document.entities[0]!;
    const role = entity.fields.find((field) => field.id === "role")!;
    const talents = entity.fields.find((field) => field.id === "talents")!;
    const portrait = entity.fields.find((field) => field.id === "portrait")!;
    if (role.kind !== "singleChoice" || talents.kind !== "multiChoice" || portrait.kind !== "image") {
      throw new Error("Unexpected fixture fields");
    }
    role.required = true;
    talents.required = true;
    talents.default = [];
    portrait.required = true;

    const packageValue = compileRuntimePackage(document);
    const resolution = await createRuntime(packageValue).resolve({
      versionId: packageValue.versionId,
      entityId: "character",
      intent: { kind: "initialize" },
    });

    expect(resolution.ok).toBe(true);
    if (!resolution.ok) return;
    expect(resolution.value.validations).toEqual([
      {
        validationId: "required_name",
        severity: "error",
        message: "Name is required.",
        targetDefinitionId: "name",
      },
      {
        validationId: "required_role",
        severity: "error",
        message: "Role is required.",
        targetDefinitionId: "role",
      },
      {
        validationId: "required_talents",
        severity: "error",
        message: "Talents is required.",
        targetDefinitionId: "talents",
      },
      {
        validationId: "required_portrait",
        severity: "error",
        message: "Portrait is required.",
        targetDefinitionId: "portrait",
      },
    ]);
    expect(resolution.value.state.values).toMatchObject({
      name: "",
      role: null,
      talents: [],
      portrait: null,
    });
  });

  it("evaluates validations targeting actions owned by the requested entity", async () => {
    const document = validDocument();
    document.validations = [document.validations[0]!];
    document.validations[0]!.targetId = "check";
    document.expressions.find((expression) => expression.id === "health_valid_expr")!.source =
      "fields.modifier > 0";
    const packageValue = compileRuntimePackage(document);

    const resolution = await createRuntime(packageValue).resolve({
      versionId: packageValue.versionId,
      entityId: "character",
      intent: { kind: "initialize", values: { name: "Hero" } },
    });

    expect(resolution.ok).toBe(true);
    if (!resolution.ok) return;
    expect(resolution.value.validations).toEqual([
      {
        validationId: "health_valid",
        severity: "error",
        message: "Health must be non-negative",
        targetDefinitionId: "check",
      },
    ]);
    expect(resolution.value.projection.sheets[0]?.sections[0]?.elements[3]).toMatchObject({
      kind: "action",
      actionId: "check",
      validations: resolution.value.validations,
    });
  });

  it("reports computed arithmetic diagnostics while preserving the authored fallback", async () => {
    const document = validDocument();
    document.expressions.find((expression) => expression.id === "defense_expr")!.source =
      "fields.modifier / 0";
    const packageValue = compileRuntimePackage(document);

    const resolution = await createRuntime(packageValue).resolve({
      versionId: packageValue.versionId,
      entityId: "character",
      intent: { kind: "initialize", values: { name: "Hero" } },
    });

    expect(resolution.ok).toBe(true);
    if (!resolution.ok) return;
    expect(resolution.value.derivedValues.defense).toBe(10);
    expect(resolution.value.validations).toContainEqual({
      validationId: "arithmetic_defense_expr",
      severity: "error",
      message: "division by zero",
      targetDefinitionId: "defense",
    });
  });

  it("returns budget_exceeded without a partial resolution", async () => {
    const compiled = compileRuntimePackage(validDocument());
    const { integrity: _integrity, ...unsigned } = compiled;
    const packageValue = signSystemPackage({
      ...unsigned,
      effectiveLimits: { ...compiled.effectiveLimits, sheetEvaluationNodes: 1 },
    });

    const result = await createRuntime(packageValue).resolve({
      versionId: packageValue.versionId,
      entityId: "character",
      intent: { kind: "initialize", values: { name: "Hero" } },
    });

    expect(result).toEqual({
      ok: false,
      error: { code: "budget_exceeded", message: "This takes more dice or more steps than are allowed." },
    });
  });

  it("maps missing and corrupt packages and validates the authoritative secret", async () => {
    expect(() =>
      createSystemRuntime({
        loadPackage: async () => null,
        authoritativeRollSecret: "short",
      }),
    ).toThrow("Authoritative roll secret must be at least 32 UTF-8 bytes.");

    const missing = createSystemRuntime({
      loadPackage: async () => null,
      authoritativeRollSecret: "0123456789abcdef0123456789abcdef",
    });
    await expect(
      missing.resolve({
        versionId: "00000000-0000-4000-8000-000000000099",
        entityId: "character",
        intent: { kind: "initialize" },
      }),
    ).resolves.toMatchObject({ ok: false, error: { code: "not_found" } });

    const corrupt = createSystemRuntime({
      loadPackage: async () => {
        throw new PublishedPackageCorruptError("00000000-0000-4000-8000-000000000099");
      },
      authoritativeRollSecret: "0123456789abcdef0123456789abcdef",
    });
    await expect(
      corrupt.resolve({
        versionId: "00000000-0000-4000-8000-000000000099",
        entityId: "character",
        intent: { kind: "initialize" },
      }),
    ).resolves.toMatchObject({ ok: false, error: { code: "invalid_package" } });
  });
});
