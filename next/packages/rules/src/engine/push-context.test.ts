import { Value } from "@sinclair/typebox/value";
import { describe, expect, it } from "vitest";

import { decodeSystemDocument } from "../package/codec.ts";
import { d20Document } from "../package/fixtures/d20.ts";
import { compileDocument } from "../language/compile-document.ts";
import { createSystemRuntime } from "./runtime.ts";
import { PushContextSchema } from "./push-context.ts";

const versionId = "00000000-0000-4000-8000-000000000001";

/** A roll of two dice that may be pushed once, unless it succeeds. */
async function pushable(successThreshold = 99) {
  const document = structuredClone(d20Document);
  const action = document.actions.find((candidate) => candidate.id === "check");
  if (action?.kind !== "roll") throw new Error("Missing reference roll action");
  document.expressions.find((expression) => expression.id === action.expressionId)!.source =
    'group("pool", "Pool", dice(2, 6))';
  action.inputs = [];
  action.outputTemplate =
    "{fields.health.current} of {fields.health.max}, modifier {fields.modifier}: {total}";
  action.pushPolicy = {
    version: "1.0",
    maxAttempts: 1,
    successThreshold,
    allowOnSuccess: false,
    groups: [{ groupId: "pool", lockedFaces: [], reportedFaces: [1, 6] }],
  };
  const decoded = decodeSystemDocument(document);
  if (!decoded.ok) throw new Error(JSON.stringify(decoded));
  const compiled = compileDocument(decoded.value, {
    systemId: "00000000-0000-4000-8000-000000000000",
    versionId,
    semanticVersion: "1.0.0",
  });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics));
  const runtime = createSystemRuntime({
    loadPackage: async () => compiled.value,
    authoritativeRollSecret: "0123456789abcdef0123456789abcdef",
  });
  const created = await runtime.resolve({
    versionId,
    entityId: "character",
    intent: { kind: "initialize" },
  });
  if (!created.ok) throw new Error(created.error.message);
  const rolled = await runtime.resolve({
    versionId,
    entityId: "character",
    state: created.value.state,
    intent: {
      kind: "action",
      actionId: "check",
      inputs: {},
      executionId: "00000000-0000-4000-8000-000000000009",
    },
  });
  if (!rolled.ok) throw new Error(rolled.error.message);
  const { state, roll: parent, pushContext: context } = rolled.value;
  if (parent === null || context === undefined) throw new Error("Expected a roll that can be pushed");
  const prepared = await runtime.prepareResolve({ versionId, entityId: "character" });
  if (!prepared.ok) throw new Error(prepared.error.message);
  return { rolled, state, parent, context, resolve: prepared.value };
}

describe("push snapshot of output placeholders", () => {
  it("accepts resource parts used by a pushable roll's output template", async () => {
    const { rolled } = await pushable();
    expect(rolled.value.pushContext?.outputValues).toEqual({
      "fields.health.current": "10",
      "fields.health.max": "10",
      "fields.modifier": "0",
    });
    expect([...Value.Errors(PushContextSchema, rolled.value.pushContext)]).toEqual([]);
  });

  it("still rejects keys outside the placeholder scopes", () => {
    const key = (name: string) => Value.Check(PushContextSchema.properties.outputValues, { [name]: "1" });
    expect(key("item.charges.max")).toBe(true);
    expect(key("fields.health.other")).toBe(false);
    expect(key("target.defense")).toBe(false);
  });
});

describe("the pushes of a roll", () => {
  const rollId = "00000000-0000-4000-8000-000000000009";

  it("gives a new roll its push record", async () => {
    const { parent } = await pushable();
    const count = (face: number) => parent.dice.filter((die) => die.value === face).length;
    expect(parent.push).toEqual({
      version: "1.0",
      rollId,
      rootRollId: rollId,
      parentRollId: null,
      attempt: 0,
      maxAttempts: 1,
      rerolledDiceIds: [],
      faceOutcomes: [
        { groupId: "pool", face: 1, combinedCount: count(1), rerolledCount: 0 },
        { groupId: "pool", face: 6, combinedCount: count(6), rerolledCount: 0 },
      ],
    });
  });

  it("says whether a roll can be pushed, and why not", async () => {
    const { state, parent, context, resolve } = await pushable();
    const options = { nextAttempt: 1, maxAttempts: 1 };
    expect(resolve.pushOptions({ state, parent, context })).toEqual({
      ok: true,
      value: { ...options, canPush: true, reason: null, eligibleDiceIds: parent.dice.map((die) => die.id) },
    });
    const pushed = resolve({
      state,
      intent: { kind: "push", parent, context, executionId: "00000000-0000-4000-8000-00000000000a" },
    });
    if (!pushed.ok || pushed.value.roll === null) throw new Error("Expected a pushed roll");
    expect(resolve.pushOptions({ state, parent: pushed.value.roll, context })).toMatchObject({
      value: { canPush: false, reason: "exhausted", eligibleDiceIds: [], nextAttempt: 2 },
    });
    const other = { ...context, packageChecksum: "other" };
    expect(resolve.pushOptions({ state, parent, context: other })).toMatchObject({
      value: { canPush: false, reason: "rules_changed" },
    });
  });

  it("refuses to push a success when the action does not allow it", async () => {
    const { state, parent, context, resolve } = await pushable(2);
    expect(resolve.pushOptions({ state, parent, context })).toMatchObject({
      value: { canPush: false, reason: "successful_roll", eligibleDiceIds: [] },
    });
  });
});
