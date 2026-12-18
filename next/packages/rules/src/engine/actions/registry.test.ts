import { describe, expect, it } from "vitest";

import {
  ActionV1Schema,
  type ActionV1,
  type EntityDefinitionV1,
  type SystemPackageV1,
} from "../../package/schema/index.ts";
import { validDocument } from "../../package/schema/test-values.ts";
import type { RuntimeStateV1 } from "../runtime-types.ts";
import { initializeState } from "../state.ts";
import type { ActionRun } from "./action-kind.ts";
import { actionDeckId, actionKind, actionResourceIds } from "./registry.ts";

const roll: ActionV1 = {
  kind: "roll",
  id: "check",
  label: "Check",
  expressionId: "check_expr",
  inputs: [{ id: "bonus", label: "Bonus", valueType: "integer", required: false, default: 0 }],
  outputTemplate: "{total}",
  outcomes: [{ expressionId: "outcome_expr" } as never],
  details: [{ expressionId: "detail_expr" } as never],
};
const bump: ActionV1 = {
  kind: "resourceBump",
  id: "hurt",
  label: "Hurt",
  resourceId: "health",
  operation: { kind: "delta", amount: -2 },
};
const batch: ActionV1 = {
  kind: "resourceBatch",
  id: "rest",
  label: "Rest",
  steps: [
    { resourceId: "health", operation: { kind: "delta", amount: 100 } },
    { resourceId: "health", operation: { kind: "delta", amount: -1 } },
  ],
};
const draw: ActionV1 = { kind: "draw", id: "draw_card", label: "Draw", deckId: "tarot", count: 2 };
const shuffle: ActionV1 = { kind: "shuffle", id: "shuffle_cards", label: "Shuffle", deckId: "lost" };

const packageWithDeck = { decks: [{ id: "tarot", label: "Tarot" }] } as unknown as SystemPackageV1;

function character(): { entity: EntityDefinitionV1; state: RuntimeStateV1 } {
  const entity = validDocument().entities.find((candidate) => candidate.id === "character")!;
  const state = initializeState(entity as EntityDefinitionV1, { name: "Hero" });
  if (!state.ok) throw new Error(state.error.message);
  return { entity: entity as EntityDefinitionV1, state: state.value };
}

function run(overrides: Partial<ActionRun> = {}): ActionRun {
  return {
    packageValue: packageWithDeck,
    ...character(),
    inputs: {},
    campaignRoll: undefined,
    deck: undefined,
    executionId: "00000000-0000-4000-8000-000000000009",
    secret: "0123456789abcdef0123456789abcdef",
    ...overrides,
  };
}

describe("action kind registry", () => {
  it("has a behaviour for every kind the action schema allows", () => {
    const kinds = ActionV1Schema.anyOf.map((schema) => schema.properties.kind.const);
    expect(kinds).toEqual(["roll", "resourceBump", "resourceBatch", "draw", "shuffle"]);
    for (const action of [roll, bump, batch, draw, shuffle]) {
      expect(typeof actionKind(action).execute).toBe("function");
    }
  });

  it("names every expression, resource and deck with its path in the action", () => {
    expect(actionKind(roll).references(roll)).toEqual([
      { kind: "expression", id: "check_expr", path: "/expressionId" },
      { kind: "expression", id: "outcome_expr", path: "/outcomes/0/expressionId" },
      { kind: "expression", id: "detail_expr", path: "/details/0/expressionId" },
    ]);
    expect(
      actionKind(batch)
        .references(batch)
        .map((reference) => reference.path),
    ).toEqual(["/steps/0/resourceId", "/steps/1/resourceId"]);
    expect(actionKind(draw).references(draw)).toEqual([{ kind: "deck", id: "tarot", path: "/deckId" }]);
  });

  it("derives the changed resources and the deck from the references", () => {
    expect(actionResourceIds(bump)).toEqual(["health"]);
    expect(actionResourceIds(batch)).toEqual(["health", "health"]);
    expect(actionResourceIds(roll)).toEqual([]);
    expect(actionDeckId(shuffle)).toBe("lost");
    expect(actionDeckId(bump)).toBeNull();
  });

  it("shows sheet inputs for rolls only and a deck for deck actions only", () => {
    expect(
      actionKind(roll)
        .inputs(roll)
        .map((input) => input.id),
    ).toEqual(["bonus"]);
    expect(actionKind(bump).inputs(bump)).toEqual([]);
    expect(actionKind(draw).deckView(draw, packageWithDeck)).toEqual({
      deckId: "tarot",
      label: "Tarot",
      count: 2,
    });
    expect(actionKind(shuffle).deckView(shuffle, packageWithDeck)).toEqual({ deckId: "lost", label: "lost" });
    expect(actionKind(roll).deckView(roll, packageWithDeck)).toBeUndefined();
  });
});

describe("resource actions", () => {
  it("bumps a resource and reports it changed", () => {
    const result = actionKind(bump).execute(bump, run());
    expect(result.ok && result.value.state?.values.health).toEqual({ current: 4, max: 6 });
    expect(result.ok && result.value.changedDefinitionIds).toEqual(["health"]);
  });

  it("refuses a bump past the resource's bounds", () => {
    const far: ActionV1 = { ...bump, operation: { kind: "delta", amount: -7 } };
    expect(actionKind(far).execute(far, run())).toMatchObject({
      ok: false,
      error: { code: "bad_request", message: "Resource action exceeds its bounds." },
    });
  });

  it("clamps batch steps and reports only resources that end up changed", () => {
    const result = actionKind(batch).execute(batch, run());
    expect(result.ok && result.value.state?.values.health).toEqual({ current: 5, max: 6 });
    expect(result.ok && result.value.changedDefinitionIds).toEqual(["health"]);
    const roundTrip: ActionV1 = {
      ...batch,
      steps: [
        { resourceId: "health", operation: { kind: "delta", amount: -1 } },
        { resourceId: "health", operation: { kind: "reset" } },
      ],
    };
    const unchanged = actionKind(roundTrip).execute(roundTrip, run());
    expect(unchanged.ok && unchanged.value.changedDefinitionIds).toEqual([]);
  });

  it("refuses inputs and campaign roll contexts", () => {
    expect(actionKind(bump).execute(bump, run({ inputs: { extra: 1 } }))).toMatchObject({
      ok: false,
      error: { message: "Resource actions do not accept inputs." },
    });
    expect(actionKind(batch).execute(batch, run({ campaignRoll: {} }))).toMatchObject({
      ok: false,
      error: { message: "A resource action cannot use a campaign roll context." },
    });
    expect(actionKind(draw).execute(draw, run({ inputs: { extra: 1 } }))).toMatchObject({
      ok: false,
      error: { message: "Deck actions do not accept inputs." },
    });
  });
});

describe("roll actions", () => {
  it("decodes inputs and leaves evaluation until the character is observed", () => {
    const result = actionKind(roll).execute(roll, run({ inputs: { bonus: 3 } }));
    expect(result.ok && result.value.pendingRoll).toMatchObject({
      actionId: "check",
      expressionId: "check_expr",
      inputs: { bonus: 3 },
    });
    expect(result.ok && result.value.state).toBeUndefined();
  });

  it("refuses an input the action does not define", () => {
    expect(actionKind(roll).execute(roll, run({ inputs: { other: 1 } }))).toMatchObject({
      ok: false,
      error: { message: "Action input is unknown." },
    });
  });
});
