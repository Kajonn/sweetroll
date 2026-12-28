import type { TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";
import { describe, expect, it } from "vitest";

import {
  createSystemRuntime,
  type NormalizedRoll,
  type RuntimeResolution,
  type RuntimeStateV1,
  type SystemRuntime,
} from "../engine/runtime.ts";
import { compileDocument } from "../language/compile-document.ts";
import { decodeSystemDocument } from "../package/codec.ts";
import { advancedD20Document } from "../package/fixtures/advanced-d20.ts";
import { derivedTemplateDocument } from "../package/fixtures/campaign-derived.ts";
import { emberRoadDocument } from "../package/fixtures/card-decks.ts";
import { customDiceDocument, customDiceFixtures } from "../package/fixtures/custom-dice.ts";
import { d20Document } from "../package/fixtures/d20.ts";
import { d6SuccessPoolDocument } from "../package/fixtures/d6-success-pool.ts";
import { dynamicPoolDocument, dynamicPoolFixtures } from "../package/fixtures/dynamic-pools.ts";
import { namedDicePoolDocument } from "../package/fixtures/named-dice-pool.ts";
import {
  gradedPercentileDocument,
  gradedPushDocument,
  movesDocument,
} from "../package/fixtures/outcome-systems.ts";
import { bridgeContestDocument } from "../package/fixtures/opposed.ts";
import { pbta2d6Document } from "../package/fixtures/pbta-2d6.ts";
import type { SystemDocumentV1, SystemPackageV1 } from "../package/schema/index.ts";
import { CharacterStateV1Schema, CharacterViewV1Schema, RollResultV1Schema } from "./index.ts";

const SECRET = "0123456789abcdef0123456789abcdef";
const ids = {
  systemId: "00000000-0000-4000-8000-000000000000",
  versionId: "00000000-0000-4000-8000-000000000001",
  semanticVersion: "1.0.0",
};
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SWORD_ENTRY = "00000000-0000-4000-8000-00000000e001";

/** The slot fixture's character also carries a sword, so entries and granted actions are checked. */
function withSword(state: RuntimeStateV1): RuntimeStateV1 {
  return {
    ...state,
    entries: {
      [SWORD_ENTRY]: {
        entryId: SWORD_ENTRY,
        slotId: "inventory",
        templateId: "sword",
        values: { damage_bonus: 2, name: "Ember", fuel: { current: 1, max: 3 } },
      },
    },
  };
}

type Prepare = (state: RuntimeStateV1) => RuntimeStateV1;
const fixtures: Array<[string, SystemDocumentV1, Prepare?]> = [
  ["d20", d20Document],
  ["d6 success pool", d6SuccessPoolDocument],
  ["2d6 moves", pbta2d6Document],
  ["advanced d20", advancedD20Document()],
  ["slot templates", derivedTemplateDocument(), withSword],
  ["card decks", emberRoadDocument],
  ["named dice pool", namedDicePoolDocument()],
  ["banded moves", movesDocument()],
  ["graded percentile", gradedPercentileDocument()],
  ["graded push", gradedPushDocument()],
  ["opposed and targeted rolls", bridgeContestDocument],
  ...customDiceFixtures.map((fixture): [string, SystemDocumentV1] => [
    `custom dice ${fixture.id}`,
    customDiceDocument(fixture),
  ]),
  ...dynamicPoolFixtures.map((fixture): [string, SystemDocumentV1] => [
    `dynamic pool ${fixture.id}`,
    dynamicPoolDocument(fixture),
  ]),
];

type Checked = {
  results: number;
  rolls: number;
  pushes: number;
  draws: number;
  entries: number;
  contested: number;
};
const none = (): Checked => ({ results: 0, rolls: 0, pushes: 0, draws: 0, entries: 0, contested: 0 });
const total = none();

function expectDocument(schema: TSchema, value: unknown, label: string): void {
  const error = Value.Errors(schema, value).First();
  expect(error === undefined ? null : `${label}: ${error.path} ${error.message}`).toBeNull();
}

function expectResolution(resolution: RuntimeResolution, label: string, checked: Checked): void {
  expectDocument(CharacterStateV1Schema, resolution.state, `${label} state`);
  expectDocument(CharacterViewV1Schema, resolution.projection, `${label} view`);
  checked.results += 1;
  if (resolution.roll === null) return;
  expectDocument(RollResultV1Schema, resolution.roll, `${label} roll`);
  checked.rolls += 1;
  if (resolution.roll.breakdown.cards) checked.draws += 1;
  if (resolution.roll.targetCharacterId || resolution.roll.respondsTo) checked.contested += 1;
}

/** The caller stamps the durable push identity on a saved roll before it can be pushed. */
function saved(roll: NormalizedRoll, packageValue: SystemPackageV1): NormalizedRoll {
  const action = packageValue.actions.find((candidate) => candidate.id === roll.actionId);
  const maxAttempts = action?.kind === "roll" ? (action.pushPolicy?.maxAttempts ?? 1) : 1;
  const rollId = uuid(9000);
  return {
    ...roll,
    push: {
      version: "1.0",
      rollId,
      rootRollId: rollId,
      parentRollId: null,
      attempt: 0,
      maxAttempts,
      rerolledDiceIds: [],
      faceOutcomes: [],
    },
  };
}

/**
 * Creates every playable character of the fixture, runs every action its
 * sheet shows with the action's defaults, and pushes every roll that allows
 * it, checking each result against the document schemas.
 */
async function exercise(
  name: string,
  document: SystemDocumentV1,
  prepare: Prepare = (state) => state,
): Promise<Checked> {
  const checked = none();
  const decoded = decodeSystemDocument(document);
  if (!decoded.ok) throw new Error(`${name} does not decode`);
  const compiled = compileDocument(decoded.value, ids);
  if (!compiled.ok) throw new Error(`${name} does not compile: ${JSON.stringify(compiled.diagnostics)}`);
  const packageValue = compiled.value;
  const runtime: SystemRuntime = createSystemRuntime({
    loadPackage: async () => packageValue,
    authoritativeRollSecret: SECRET,
  });
  let n = 0;
  for (const entity of packageValue.entities.filter((candidate) => candidate.kind !== "npc")) {
    const scope = { versionId: ids.versionId, entityId: entity.id };
    const created = await runtime.resolve({ ...scope, intent: { kind: "initialize" } });
    if (!created.ok) throw new Error(`${name}/${entity.id} does not initialize: ${created.error.message}`);
    expectResolution(created.value, `${name}/${entity.id} initialize`, checked);
    const observed = await runtime.resolve({
      ...scope,
      state: prepare(created.value.state),
      intent: { kind: "observe" },
    });
    if (!observed.ok) throw new Error(`${name}/${entity.id} does not observe: ${observed.error.message}`);
    expectResolution(observed.value, `${name}/${entity.id} observe`, checked);
    const state = observed.value.state;
    checked.entries += Object.keys(state.entries).length;
    const actions = observed.value.projection.sheets
      .flatMap((sheet) => sheet.sections)
      .flatMap((section) => section.elements)
      .flatMap((element) => (element.kind === "action" ? [element] : []));
    for (const action of actions) {
      const label = `${name}/${entity.id}/${action.id}`;
      const run = await runtime.resolve({
        ...scope,
        state,
        intent: {
          kind: "action",
          actionId: action.actionId,
          inputs: {},
          executionId: uuid(++n),
          ...(action.entryId === undefined ? {} : { entryId: action.entryId }),
          ...(action.deck === undefined ? {} : { deck: { state: null } }),
          ...(action.target || action.respondsTo
            ? {
                campaignRoll: {
                  ...(action.target
                    ? { target: { characterId: uuid(8000), entityId: action.target.entityId, state } }
                    : {}),
                  ...(action.respondsTo ? { opposed: { rollId: uuid(8001), total: 10 } } : {}),
                },
              }
            : {}),
        },
      });
      if (!run.ok) throw new Error(`${label} fails: ${run.error.code} ${run.error.message}`);
      expectResolution(run.value, label, checked);
      if (run.value.roll === null || run.value.pushContext === undefined) continue;
      const pushed = await runtime.resolve({
        ...scope,
        state,
        intent: {
          kind: "push",
          parent: saved(run.value.roll, packageValue),
          context: run.value.pushContext,
          executionId: uuid(++n),
        },
      });
      if (!pushed.ok) continue;
      expectResolution(pushed.value, `${label} push`, checked);
      checked.pushes += 1;
    }
  }
  return checked;
}

describe("result documents", () => {
  it.each(fixtures)("describe every result of the %s fixture", async (name, document, prepare) => {
    const checked = await exercise(name, document, prepare);
    expect(checked.rolls).toBeGreaterThan(0);
    for (const key of Object.keys(total) as Array<keyof Checked>) total[key] += checked[key];
  });

  it("covered pushes, deck draws, slot entries, contested rolls and resource actions", () => {
    expect(total.pushes).toBeGreaterThan(0);
    expect(total.draws).toBeGreaterThan(0);
    expect(total.entries).toBeGreaterThan(0);
    expect(total.contested).toBeGreaterThan(1);
    expect(total.results).toBeGreaterThan(total.rolls + 2 * fixtures.length);
  });

  it("reject documents without their version, of another version or with unknown properties", () => {
    const state = { schemaVersion: "1.0", values: { might: 3 }, entries: {} };
    expect(Value.Check(CharacterStateV1Schema, state)).toBe(true);
    expect(Value.Check(CharacterStateV1Schema, { ...state, schemaVersion: "2.0" })).toBe(false);
    expect(Value.Check(CharacterStateV1Schema, { ...state, revision: 1 })).toBe(false);
    expect(Value.Check(CharacterStateV1Schema, { ...state, values: { might: { current: 1 } } })).toBe(false);

    const roll = {
      schemaVersion: "1.0",
      actionId: "check",
      expression: "d20",
      dice: [],
      bindings: [],
      total: 3,
      output: "3",
      audience: "owner_only",
      breakdown: { version: "1.0", rootId: "root", groups: [], terms: [] },
    };
    const { schemaVersion: _version, ...unversioned } = roll;
    expect(Value.Check(RollResultV1Schema, roll)).toBe(true);
    expect(Value.Check(RollResultV1Schema, unversioned)).toBe(false);
    expect(Value.Check(RollResultV1Schema, { ...roll, schemaVersion: "2.0" })).toBe(false);
  });
});
