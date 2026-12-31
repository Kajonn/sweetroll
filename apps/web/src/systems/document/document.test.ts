import { assessDocument, blankSystemDocument } from "@sweetroll/rules/authoring";
import { derivedTemplateDocument, emberRoadDocument } from "@sweetroll/rules/fixtures";
import { describe, expect, it } from "vitest";
import { trailDocument } from "../../../tests/support/trail.ts";
import { addEntity, addField, addTemplate, showOnSheet } from "./add.ts";
import { changeKind, changeMaximum, changeValueType } from "./kinds.ts";
import { moved, withActions } from "./edit.ts";
import { documentIds, idFor } from "./ids.ts";
import {
  removeAction,
  removeCheck,
  removeDataset,
  removeEntity,
  removeField,
  removeSlot,
  removeTemplate,
} from "./remove.ts";
import { renameField, renameInput } from "./rename.ts";
import { numberLimits, resourceLimits } from "./limits.ts";
import type { Owner, SystemDocument } from "./types.ts";
import { formulaUses, withFormula } from "./uses.ts";
import { inWords, readersOfField, wordsFor } from "./words.ts";

const hero: Owner = { kind: "entity", id: "hero" };
const spear: Owner = { kind: "template", id: "spear" };
const problems = (document: SystemDocument) => assessDocument(document).assessment.diagnostics;
const has = (document: SystemDocument, text: string) => JSON.stringify(document).includes(text);
const sourceOf = (document: SystemDocument, id: string) =>
  document.expressions.find((expression) => expression.id === id)?.source;

it("makes IDs from names", () => {
  expect(idFor("Might (base)", new Set())).toBe("might_base");
  expect(idFor("Ängelns öga", new Set())).toBe("angelns_oga");
  expect(idFor("7 seas", new Set())).toBe("seas");
  expect(idFor("力", new Set(), "attribute")).toBe("attribute");
  expect(idFor("Might", new Set(["might", "might_2"]))).toBe("might_3");
  expect(idFor("a".repeat(80), new Set(["a".repeat(64)]))).toBe(`${"a".repeat(62)}_2`);
});

it("moves one thing of a list", () => {
  expect(moved(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
  expect(moved(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
});

describe("adding", () => {
  it("builds a character that can be played from nothing", () => {
    let { document, entityId } = addEntity(blankSystemDocument("Salt"), { name: "Sailor" });
    const owner = { kind: "entity", id: entityId } as const;
    const kinds = [
      "text",
      "integer",
      "decimal",
      "boolean",
      "singleChoice",
      "multiChoice",
      "resource",
    ] as const;
    for (const kind of [...kinds, "computed", "image"] as const)
      ({ document } = addField(document, owner, { name: `My ${kind}`, kind }));
    ({ document } = addField(document, owner, { name: "Hidden", kind: "integer", shown: false }));
    ({ document } = addTemplate(document, { name: "Rope", kind: "item" }));
    expect(problems(document)).toEqual([]);
    const [sheet] = document.sheets;
    expect(sheet).toMatchObject({ targetEntityId: "sailor", label: "Sailor" });
    expect(sheet?.sections[0]?.elements).toHaveLength(9);
    expect(new Set(documentIds(document)).size).toBe(documentIds(document).size);
  });

  it("puts something into the section that it is for", () => {
    const element = { kind: "heading", text: "Speech", level: 3 } as const;
    const { sheets } = showOnSheet(trailDocument, "hero", element, "gear_section");
    expect(sheets[0]?.sections[1]?.elements.at(-1)).toEqual({ ...element, id: "speech_element" });
  });
});

describe("removing", () => {
  it("takes an attribute out of the sheets, actions and checks, and leaves formulas to people", () => {
    const next = removeField(trailDocument, hero, "health");
    expect(has(next, "meter_health")).toBe(false);
    expect(next.actions.map(({ id }) => id)).not.toContain("camp");
    expect(has(next, "use_camp")).toBe(false);
    expect(next.validations).toEqual([]);
    expect(sourceOf(next, "health_ok")).toBeUndefined();
    expect(problems(next)).toEqual([]);

    const broken = removeField(trailDocument, hero, "grace");
    expect(sourceOf(broken, "guard_value")).toBe("10 + fields.grace");
    expect(problems(broken)).not.toEqual([]);
    expect(problems(removeField(broken, hero, "guard"))).toEqual([]);
  });

  it("takes an action with its formulas and its button", () => {
    const next = removeAction(trailDocument, { actionId: "test_might" });
    expect(["test_roll", "is_great", "is_weak"].map((id) => sourceOf(next, id))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(has(next, "use_test")).toBe(false);
    expect(problems(next)).toEqual([]);
  });

  it("keeps a formula that something else uses too", () => {
    const one = removeTemplate(trailDocument, "axe");
    expect(sourceOf(one, "strike_roll")).toBeDefined();
    expect(sourceOf(one, "axe_damage_roll")).toBeUndefined();
    expect(sourceOf(removeTemplate(one, "spear"), "strike_roll")).toBeUndefined();
  });

  it("takes places, tables, checks and kinds of character", () => {
    expect(has(removeSlot(trailDocument, "gear"), '"gear"')).toBe(false);
    expect(problems(removeCheck(trailDocument, "low_health"))).toEqual([]);
    const cardless = removeDataset(trailDocument, "omens");
    expect(cardless).toMatchObject({ decks: [], referenceData: [] });
    expect(problems(cardless)).toEqual([]);
    const { document } = addEntity(trailDocument, { name: "Wolf", kind: "npc" });
    const without = removeEntity(document, "wolf");
    expect(without).toEqual(trailDocument);
    expect(removeEntity(trailDocument, "hero")).toMatchObject({ entities: [], sheets: [], validations: [] });
  });
});

describe("another ID", () => {
  it("is followed by everything that knows an attribute", () => {
    let next = renameField(trailDocument, hero, { from: "health", to: "vigour" });
    next = renameField(next, hero, { from: "might", to: "strength" });
    expect(problems(next)).toEqual([]);
    expect(sourceOf(next, "health_ok")).toBe("fields.vigour.current > 3");
    expect(sourceOf(next, "strike_roll")).toContain("+ fields.strength");
    expect(has(next, "fields.might") || has(next, '"health"')).toBe(false);
  });

  it("works for the attributes of an item", () => {
    const document = derivedTemplateDocument() as SystemDocument;
    const owner = { kind: "template", id: "sword" } as const;
    let next = renameField(document, owner, { from: "damage_bonus", to: "edge" });
    next = renameField(next, owner, { from: "fuel", to: "oil" });
    expect(problems(next)).toEqual(problems(document));
    expect(sourceOf(next, "sword_damage_expr")).toBe("d8 + item.edge");
    expect(has(next, '"fuel"')).toBe(false);
  });

  it("works for a choice before a roll", () => {
    const place = { actionId: "test_might" };
    const next = renameInput(trailDocument, place, { from: "bonus", to: "luck" });
    expect(problems(next)).toEqual([]);
    expect(sourceOf(next, "test_roll")).toContain("inputs.luck");
  });
});

describe("words", () => {
  const roll = { kind: "roll", actionId: "test_might" } as const;
  const words = (use: Parameters<typeof wordsFor>[1], document = trailDocument) =>
    wordsFor(document, use).map(({ source }) => source);

  it("are what a formula can read", () => {
    expect(words({ kind: "computed", owner: hero, fieldId: "guard" })).toEqual(
      expect.arrayContaining(["fields.might", "fields.health.current", "fields.health.max", 'count("gear")']),
    );
    expect(words(roll)).toEqual(expect.arrayContaining(["fields.guard", "inputs.edge", "inputs.bonus"]));
    expect(words(roll)).not.toContain("roll.total");
    expect(words({ kind: "outcomes", bandId: "great", actionId: "test_might" })).toContain("roll.total");
    const strike = { templateId: "spear", actionId: "strike" };
    expect(words({ kind: "roll", ...strike })).toEqual(
      expect.arrayContaining(["item.reach", "fields.might"]),
    );
    // Without another character the roll itself cannot read one, but its outcomes can.
    expect(words({ kind: "roll", ...strike })).not.toContain("target.might");
    expect(words({ kind: "details", bandId: "x", ...strike })).toContain("target.might");
    const ofItem = words({ kind: "computed", owner: spear, fieldId: "x" });
    expect(ofItem).toContain("fields.might");
    expect(ofItem).not.toContain("fields.guard");
  });

  it("say a formula with the names of things", () => {
    const guard = { kind: "computed", owner: hero, fieldId: "guard" } as const;
    expect(inWords(trailDocument, guard, "10 + fields.grace * 2")).toBe("10 + Grace × 2");
    expect(inWords(trailDocument, guard, "fields.health.current - fields.health.max")).toBe(
      "Health − Health, highest",
    );
    expect(inWords(trailDocument, guard, 'if(fields.calling == "scout", count("gear"), 0)')).toBe(
      "if(Calling = “Scout”, Number of entries in Gear, 0)",
    );
    const great = { kind: "outcomes", bandId: "great", actionId: "test_might" } as const;
    expect(inWords(trailDocument, great, "roll.total >= inputs.bonus && true")).toBe(
      "the total ≥ Bonus and true",
    );
    expect(inWords(trailDocument, great, "true")).toBe("always");
    expect(inWords(trailDocument, undefined, "fields.unknown + 1")).toBe("fields.unknown + 1");
  });

  it("tell what reads an attribute", () => {
    const uses = formulaUses(trailDocument);
    expect(readersOfField(trailDocument, hero, "might", uses)).toEqual(["Strike", "Test Might"]);
    expect(readersOfField(trailDocument, hero, "grace", uses)).toEqual(["Guard"]);
    expect(readersOfField(trailDocument, hero, "notes", uses)).toEqual([]);
  });
});

it("gives a formula to what uses it", () => {
  const wanted = { name: "Search", context: "roll", resultType: "number", source: "d20" } as const;
  const next = withFormula(emberRoadDocument as SystemDocument, wanted, (document, expressionId) =>
    withActions(document, undefined, (actions) => [
      ...actions,
      { kind: "roll", id: "search", label: "Search", expressionId, inputs: [], outputTemplate: "{total}" },
    ]),
  );
  expect(formulaUses(next).get("search_formula")).toEqual([{ kind: "roll", actionId: "search" }]);
});

describe("changing what an attribute is", () => {
  const fieldOf = (document: SystemDocument, id: string) =>
    document.entities[0]?.fields.find((field) => field.id === id);

  it("keeps the ID and leaves no formula behind", () => {
    const next = changeKind(trailDocument, hero, "guard", "integer");
    expect(fieldOf(next, "guard")).toMatchObject({ kind: "integer", label: "Guard" });
    expect(next.expressions.length).toBe(trailDocument.expressions.length - 1);
    expect(problems(next)).toEqual([]);
    expect(problems(changeKind(next, hero, "guard", "computed"))).toEqual([]);
  });

  it("lets a formula decide the highest value, and a number again", () => {
    const before = fieldOf(trailDocument, "health");
    const next = changeMaximum(trailDocument, hero, "health", true);
    expect(fieldOf(next, "health")).toMatchObject({ max: 99, startFull: true });
    expect(problems(next)).toEqual([]);
    expect(fieldOf(changeMaximum(next, hero, "health", false), "health")).toEqual(before);
  });

  it("changes what a calculated attribute gives together with its formula", () => {
    const next = changeValueType(trailDocument, hero, "guard", "boolean");
    expect(fieldOf(next, "guard")).toMatchObject({ valueType: "boolean" });
    expect(problems(next).map(({ message }) => message)).toEqual([
      "inferred type number does not match declared boolean",
    ]);
  });
});

describe("limits", () => {
  it("keep the number that a character starts with between them", () => {
    const range = { min: 0, max: 10, default: 0 };
    expect(numberLimits(range, { min: 5 })).toEqual({ min: 5, max: 10, default: 5 });
    expect(numberLimits({ ...range, default: 8 }, { max: 6 })).toEqual({ min: 0, max: 6, default: 6 });
  });

  it("keep a resource full when it started full", () => {
    const full = { min: 0, max: 20, default: { current: 10, max: 10 } };
    expect(resourceLimits(full, { highest: 15 }).default).toEqual({ current: 15, max: 15 });
    expect(resourceLimits(full, { highest: 30 })).toEqual({
      min: 0,
      max: 30,
      default: { current: 30, max: 30 },
    });
    expect(resourceLimits(full, { max: 8 })).toEqual({ min: 0, max: 8, default: { current: 8, max: 8 } });
    const empty = { ...full, default: { current: 0, max: 10 } };
    expect(resourceLimits(empty, { highest: 15 }).default).toEqual({ current: 0, max: 15 });
    expect(resourceLimits(empty, { min: 2 }).default).toEqual({ current: 2, max: 10 });
  });
});
