import { describe, expect, it } from "vitest";
import {
  allFieldDocument,
  compileRuntimePackage,
  createRuntime,
  initialize,
} from "../engine/runtime-test-helpers.ts";
import type { RuntimeIntent, RuntimeResolution } from "../engine/runtime.ts";
import type { CharacterViewV1 } from "./character-view.ts";
import { changedId, estimate, type SheetChange } from "./estimate.ts";

const packageValue = compileRuntimePackage(allFieldDocument());
const runtime = createRuntime(packageValue);
const scope = { versionId: packageValue.versionId, entityId: "character" };

/** The view without what the rules compute, which an estimate leaves as it was. */
const own = (view: CharacterViewV1) =>
  view.sheets
    .flatMap((sheet) => sheet.sections.flatMap((section) => section.elements))
    .filter((element) => !(element.kind === "field" && element.fieldKind === "computed"))
    .map((element) => ({ ...element, validations: [] }));

async function resolved(before: RuntimeResolution, intent: RuntimeIntent) {
  const result = await runtime.resolve({ ...scope, state: before.state, intent });
  return result.ok ? result.value : undefined;
}

describe("an estimate", () => {
  const changes: [string, SheetChange, RuntimeIntent][] = [
    [
      "a text",
      { kind: "setField", fieldId: "name", value: "Rowan" },
      { kind: "set", fieldId: "name", value: "Rowan" },
    ],
    [
      "a choice",
      { kind: "setField", fieldId: "ready", value: true },
      { kind: "set", fieldId: "ready", value: true },
    ],
    ...(["up", "down"] as const).map((direction): [string, SheetChange, RuntimeIntent] => [
      `a step ${direction}`,
      { kind: "bumpResource", resourceId: "health", direction },
      { kind: "bump", resourceId: "health", direction },
    ]),
    ...[-3, 2, 500, -500, 0.5].map((delta): [string, SheetChange, RuntimeIntent] => [
      `an amount of ${delta}`,
      { kind: "adjustResource", resourceId: "health", delta },
      { kind: "adjust", resourceId: "health", delta },
    ]),
    ...[
      { current: 1 },
      { max: 2 },
      { current: 3, max: 4 },
      { current: 9999 },
      { max: 9999 },
      { current: 0.5 },
    ].map((to): [string, SheetChange, RuntimeIntent] => [
      `setting ${JSON.stringify(to)}`,
      { kind: "setResource", resourceId: "health", ...to },
      { kind: "setResource", resourceId: "health", ...to },
    ]),
  ];

  it.each(changes)("is what the rules make of %s", async (_name, change, intent) => {
    const before = await initialize(runtime, packageValue);
    const after = (await resolved(before, intent)) ?? before;
    expect(own(estimate(before.projection, [change]))).toEqual(own(after.projection));
  });

  it("adds changes up in their order and leaves the view it began with", async () => {
    const { projection } = await initialize(runtime, packageValue);
    const kept = structuredClone(projection);
    const down: SheetChange = { kind: "bumpResource", resourceId: "health", direction: "down" };
    const shown = estimate(projection, [
      { kind: "setResource", resourceId: "health", current: 5, max: 5 },
      down,
      down,
      { kind: "adjustResource", resourceId: "health", delta: 1 },
    ]);
    expect(own(shown)).toContainEqual(expect.objectContaining({ value: { current: 4, max: 5 } }));
    expect(projection).toEqual(kept);
  });
});

describe("an estimate of entries", () => {
  const view = {
    sheets: [
      {
        id: "sheet",
        label: "Sheet",
        sections: [
          {
            id: "gear",
            label: "Gear",
            elements: [
              {
                kind: "slot",
                id: "s1",
                slotId: "bag",
                label: "Bag",
                accepts: ["item"],
                entries: [
                  {
                    entryId: "b",
                    templateId: "rope",
                    label: "Rope",
                    values: { length: 10, wet: false },
                    quantity: 1,
                  },
                ],
              },
              {
                kind: "action",
                id: "a1",
                actionId: "climb",
                entryId: "b",
                label: "Climb",
                actionKind: "roll",
                inputs: [],
                validations: [],
              },
              { kind: "slot", id: "s2", slotId: "hands", label: "Hands", accepts: ["item"], entries: [] },
            ],
          },
        ],
      },
    ],
  } as unknown as CharacterViewV1;
  const slots = (shown: CharacterViewV1) =>
    shown.sheets[0]!.sections[0]!.elements.map((element) =>
      element.kind === "slot" ? element.entries.map((entry) => entry.entryId) : element.kind,
    );

  it("adds, moves, changes and removes them with their actions", () => {
    const added = estimate(view, [
      { kind: "addEntry", entryId: "a", slotId: "bag", templateId: null, label: "Lucky coin" },
    ]);
    expect(slots(added)).toEqual([["a", "b"], "action", []]);
    const moved = estimate(added, [
      { kind: "updateEntry", entryId: "b", slotId: "hands", values: { wet: true }, quantity: 2 },
    ]);
    expect(slots(moved)).toEqual([["a"], "action", ["b"]]);
    expect(moved.sheets[0]!.sections[0]!.elements[2]).toMatchObject({
      entries: [{ label: "Rope", values: { length: 10, wet: true }, quantity: 2 }],
    });
    expect(slots(estimate(moved, [{ kind: "removeEntry", entryId: "b" }]))).toEqual([["a"], []]);
    expect(estimate(view, [{ kind: "updateEntry", entryId: "gone", quantity: 2 }])).toEqual(view);
  });

  it("names what a change is about", () => {
    expect(changedId({ kind: "removeEntry", entryId: "b" })).toBe("b");
    expect(changedId({ kind: "bumpResource", resourceId: "health", direction: "up" })).toBe("health");
    expect(changedId({ kind: "setField", fieldId: "name", value: "" })).toBe("name");
  });
});
