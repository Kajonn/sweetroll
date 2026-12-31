import { assessDocument } from "@sweetroll/rules/authoring";
import { describe, expect, it } from "vitest";
import { trailDocument } from "../../../tests/support/trail.ts";
import {
  addAction,
  addBand,
  addDeck,
  addDie,
  addInput,
  firstRoll,
  hasDiceToPush,
  othersOfAction,
  readSymbols,
  removeBand,
  removeInput,
  resourcesFor,
  sourceOf,
  symbolsOf,
  withOwnFormulas,
  withPush,
  withPushedGroup,
  withRoll,
  writeSymbols,
} from "./actions.ts";
import { actionAt } from "./edit.ts";
import { hide, removeAction } from "./remove.ts";
import { actionInWords, conditionInWords } from "./roll-words.ts";
import type { ActionPlace, RollAction, SystemDocument } from "./types.ts";

const might: ActionPlace = { actionId: "test_might" };
const strike: ActionPlace = { templateId: "spear", actionId: "strike" };
const rollAt = (document: SystemDocument, place: ActionPlace) => actionAt(document, place) as RollAction;
const wrong = (document: SystemDocument) => assessDocument(document).assessment.diagnostics;

describe("actions of a system", () => {
  it.each([
    [{ name: "Climb", kind: "roll", source: "d20 + fields.might" } as const, "d20 + Might"],
    [{ name: "Tire", kind: "resourceBump", resourceId: "health" } as const, "Health −1"],
    [{ name: "Sleep", kind: "resourceBatch", resourceId: "health" } as const, "Health starts again"],
    [{ name: "Fate", kind: "draw", deckId: "omen_deck" } as const, "Draw 1 card from Omen deck"],
    [{ name: "Mix", kind: "shuffle", deckId: "omen_deck" } as const, "Shuffle Omen deck"],
  ])("adds one that works at once and shows it on the sheet: %o", (wanted, words) => {
    const { document, actionId } = addAction(trailDocument, wanted, { entityId: "hero" });
    expect(wrong(document)).toEqual([]);
    const action = actionAt(document, { actionId });
    expect(action?.label).toBe(wanted.name);
    expect(action && actionInWords(document, action)).toBe(words);
    expect(JSON.stringify(document.sheets)).toContain(`"actionId":"${actionId}"`);
    expect(removeAction(document, { actionId })).toEqual(trailDocument);
    const hidden = hide(document, "hero", { kind: "action", actionId });
    expect(hidden.sheets).toEqual(trailDocument.sheets);
    expect(hidden.actions).toEqual(document.actions);
  });

  it("starts with the dice that someone chose", () => {
    expect(firstRoll("d20", undefined)).toBe("d20");
    expect(firstRoll("2d6", "fields.might")).toBe("2d6 + fields.might");
    expect(firstRoll("pool", "fields.might")).toBe("countSuccesses(dice(fields.might, 6), 6)");
    expect(firstRoll("pool", undefined)).toBe("countSuccesses(dice(3, 6), 6)");
  });

  it("knows which resources an action can change", () => {
    const names = (place: Parameters<typeof resourcesFor>[1]) =>
      resourcesFor(trailDocument, place).map(({ id }) => id);
    expect(names({ actionId: "ration" })).toEqual(["health", "supplies"]);
    expect(names({ templateId: "spear" })).toEqual([]);
  });
});

describe("what follows from a roll", () => {
  it("adds and removes outcomes with their formulas", () => {
    const { document, bandId } = addBand(trailDocument, might, "outcomes", {
      name: "Fine success",
      source: "roll.total >= 6",
    });
    expect(wrong(document)).toEqual([]);
    const bands = rollAt(document, might).outcomes ?? [];
    expect(bands.map(({ label }) => label)).toEqual(["Great success", "Weak success", "Fine success"]);
    expect(conditionInWords(document, { kind: "outcomes", bandId, ...might }, "roll.total >= 6")).toBe(
      "6 or more",
    );
    expect(removeBand(document, might, "outcomes", bandId)).toEqual(trailDocument);
  });

  it("takes the last number beside the result out with its list", () => {
    const { document, bandId } = addBand(trailDocument, might, "details", {
      name: "Margin",
      source: "roll.total - 8",
    });
    expect(wrong(document)).toEqual([]);
    expect(removeBand(document, might, "details", bandId)).toEqual(trailDocument);
  });

  it("adds a choice to the roll, and takes it out again", () => {
    const before = sourceOf(trailDocument, might);
    const { document, inputId } = addInput(trailDocument, might, {
      name: "Inspired",
      valueType: "boolean",
    });
    expect(sourceOf(document, might)).toBe(`${before} + if(inputs.inspired, 1, 0)`);
    expect(wrong(document)).toEqual([]);
    expect(removeInput(document, might, inputId)).toEqual(trailDocument);
  });
});

describe("pushes", () => {
  const dice = addAction(
    trailDocument,
    { name: "Dig", kind: "roll", source: "2d6 + dice(3, 8) + 1" },
    { entityId: "hero" },
  );
  const place = { actionId: dice.actionId };

  it("names the dice that are thrown again", () => {
    const document = withPush(dice.document, place, { allowed: true, name: "Dice" });
    expect(sourceOf(document, place)).toBe(
      'group("dice", "Dice", dice(2, 6)) + group("dice_2", "Dice", dice(3, 8)) + 1',
    );
    expect(rollAt(document, place).pushPolicy?.groups.map(({ groupId }) => groupId)).toEqual([
      "dice",
      "dice_2",
    ]);
    expect(wrong(document)).toEqual([]);
    const one = withPushedGroup(document, place, "dice_2", false);
    expect(rollAt(one, place).pushPolicy?.groups.map(({ groupId }) => groupId)).toEqual(["dice"]);
    expect(withPushedGroup(one, place, "dice_2", true)).toEqual(document);
    expect(rollAt(withPush(document, place, { allowed: false, name: "" }), place).pushPolicy).toBeUndefined();
  });

  it("follow the dice of the formula", () => {
    const document = withPush(dice.document, place, { allowed: true, name: "Dice" });
    const exploding = withRoll(document, place, 'explode(group("dice", "Dice", dice(2, 6)))');
    expect(rollAt(exploding, place).pushPolicy?.groups).toEqual([
      { groupId: "dice", lockedFaces: [], reportedFaces: [], modifiers: ["explode"] },
    ]);
    expect(wrong(exploding)).toEqual([]);
    expect(rollAt(withRoll(document, place, "d6"), place).pushPolicy).toBeUndefined();
    // Halfway through typing, the formula says nothing about the dice.
    expect(rollAt(withRoll(document, place, "d6 +"), place).pushPolicy).toBeDefined();
  });

  it("take the number of the first outcome as a success", () => {
    const { pushPolicy: _, ...rest } = rollAt(trailDocument, might);
    const actions = trailDocument.actions.map((action) => (action.id === "test_might" ? rest : action));
    const document = withPush({ ...trailDocument, actions }, might, { allowed: true, name: "Dice" });
    expect(rollAt(document, might).pushPolicy?.successThreshold).toBe(8);
  });

  it("are for dice that are added up or counted", () => {
    expect(hasDiceToPush("2d6 + fields.might")).toBe(true);
    expect(hasDiceToPush("countSuccesses(dice(4, 6), 5)")).toBe(true);
    expect(hasDiceToPush("2d20kh1")).toBe(false);
    expect(hasDiceToPush('dice(2, "fate")')).toBe(false);
    expect(hasDiceToPush("fields.might")).toBe(false);
  });
});

it("tells which actions share a formula, and gives one its own", () => {
  const axe: ActionPlace = { templateId: "axe", actionId: "strike" };
  expect(othersOfAction(trailDocument, strike)).toEqual([axe]);
  const own = withOwnFormulas(trailDocument, strike);
  expect(sourceOf(own, strike)).toBe(sourceOf(trailDocument, strike));
  expect(othersOfAction(own, strike)).toEqual([]);
  expect(rollAt(own, axe)).toEqual(rollAt(trailDocument, axe));
  expect(wrong(own)).toEqual([]);
});

describe("decks and dice", () => {
  it("adds a deck with a card in it", () => {
    const { document, deckId } = addDeck(trailDocument, { name: "Weather", cards: "Winds", card: "Card 1" });
    expect(wrong(document)).toEqual([]);
    const deck = document.decks?.find(({ id }) => id === deckId);
    expect(document.referenceData.find(({ id }) => id === deck?.datasetId)?.records).toHaveLength(1);
  });

  it("adds a die, whose symbols a roll can count", () => {
    const { document, dieId } = addDie(trailDocument, { name: "Fate die", sides: 3 });
    const faces = [{ value: 0 }, { value: 1, symbols: readSymbols("Hit, hit crit×3") }, { value: 2 }];
    const dice = (document.dice ?? []).map((die) => (die.id === dieId ? { ...die, faces } : die));
    const [die] = dice;
    expect(die && symbolsOf(die)).toEqual(["hit", "crit"]);
    const { document: next } = addAction(
      { ...document, dice },
      { name: "Fate", kind: "roll", source: `countSymbol(dice(2, "${dieId}"), "hit")` },
      { entityId: "hero" },
    );
    expect(wrong(next)).toEqual([]);
  });

  it("reads symbols as people type them", () => {
    expect(readSymbols("Hit, hit crit×3; shield*2")).toEqual({ hit: 2, crit: 3, shield: 2 });
    expect(readSymbols(" ")).toEqual({});
    expect(writeSymbols({ hit: 2, crit: 1 })).toBe("hit×2, crit");
  });
});
