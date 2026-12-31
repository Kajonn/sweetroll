import { expect, it } from "vitest";
import { roll } from "../testing/sheet.tsx";
import { groupWords, nameKey, shownDice, usedValues } from "./describe.ts";
import { outcomeText } from "./outcome.ts";

const die = (id: string, value: number, more: object = {}) => ({
  id,
  sides: 6,
  value,
  kept: true,
  groupId: "g",
  ...more,
});
const group = (more: object) => ({
  groups: [
    { id: "g", label: "Trail dice", count: 3, sides: 6, operation: "sum", total: 9, diceIds: [], ...more },
  ],
});
const words = (dice: object[], more: object = {}) =>
  groupWords(
    roll({
      dice: dice as never,
      breakdown: group({ diceIds: dice.map((die) => (die as { id: string }).id), ...more }) as never,
    }),
  )[0];

it("shows the face that a system gave a die", () => {
  const dice = [
    die("a", 6),
    die("b", 5, { faceLabel: "Storm" }),
    die("c", 1, { symbols: { flame: 2, moon: 1 }, kept: false }),
  ];
  expect(shownDice({ dice })).toEqual([
    { face: "6" },
    { face: "Storm" },
    { face: "2 flame, moon", dropped: true },
  ]);
});

it("says how dice were counted", () => {
  expect(words([die("a", 6)])?.name).toBe("Trail dice (3d6)");
  expect(words([], { label: "Dice" })?.name).toBe("3d6");
  expect(words([], { dieId: "omen", label: "Omen die" })?.name).toBe("3 × Omen die");
  expect(words([], { operation: "keepHighest", keepCount: 2, modifiers: ["explode"] })?.name).toBe(
    "Trail dice (3d6), highest 2, exploding",
  );
  expect(words([], { operation: "countAtLeast", threshold: 5 })?.name).toBe(
    "Trail dice (3d6), how many show 5 or more",
  );
  expect(words([], { operation: "countSymbol", symbol: "moon" })?.name).toBe(
    "Trail dice (3d6), how many show moon",
  );
});

it("says what happened to each die", () => {
  const dice = [
    die("a", 1, { kept: false }),
    die("b", 4, { rerolledFrom: "a" }),
    die("c", 2, { explodedFrom: "b" }),
    die("d", 6, { success: true }),
    die("e", 3),
  ];
  expect(words(dice)?.dice).toEqual([
    "1, not counted",
    "4, rerolled from 1",
    "2, from an explosion",
    "6, a success",
    "3",
  ]);
});

it("names what a roll read, and leaves out what changed nothing", () => {
  const names = new Map([
    ["might", "Might"],
    ["grace", "Grace"],
    [nameKey("inputs", "edge"), "Edge"],
    [nameKey("item", "might"), "Weight"],
  ]);
  const bindings = [
    { scope: "fields", definitionId: "might", value: 2 },
    { scope: "fields", definitionId: "grace", value: 0 },
    { scope: "inputs", definitionId: "edge", value: true },
    { scope: "inputs", definitionId: "might", value: 5 },
    { scope: "item", definitionId: "might", value: 7 },
  ] as const;
  expect(usedValues({ bindings: [...bindings] }, names)).toEqual(["Might 2", "Edge", "Weight 7"]);
});

it("puts the named result before its numbers", () => {
  expect(
    outcomeText({
      outcome: { id: "great", label: "Great success" },
      details: [{ id: "m", label: "Margin", value: 3 }],
    }),
  ).toBe("Great success · Margin 3");
  expect(outcomeText({})).toBe("");
});
