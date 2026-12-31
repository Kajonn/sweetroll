import { compileExtensionDocument, compileDocument } from "@sweetroll/rules/authoring";
import { expect, it } from "vitest";
import { trailDocument } from "../../../tests/support/trail.ts";
import { addAction } from "./actions.ts";
import { addField, addTemplate } from "./add.ts";
import { baseOf, type ExtensionDraft, withBase, withItemsOf, withoutBase } from "./extension.ts";
import { addLikeRoll, addText, rollsOfOthers } from "./items.ts";
import { changeOptions } from "./kinds.ts";
import { removeTemplate } from "./remove.ts";
import type { SystemDocument } from "./types.ts";
import { wordsFor } from "./words.ts";

const id = "11111111-1111-4111-8111-111111111111";
const identity = { versionId: id, semanticVersion: "1.0.0" };
const compiled = compileDocument(trailDocument, { ...identity, systemId: id });
const empty: ExtensionDraft = {
  schemaVersion: "2.0",
  metadata: { name: "Frost pack", description: "", language: "en" },
  expressions: [],
  templates: [],
  baseVersionId: id,
};
const base = baseOf(trailDocument);
const wrongIn = (document: SystemDocument) => {
  if (!compiled.ok) throw new Error("The system of the tests does not compile.");
  const { baseVersionId: _, ...extension } = withoutBase(empty, document);
  const result = compileExtensionDocument(extension, compiled.value, { ...identity, extensionId: id });
  return result.ok ? result.value.warnings : result.diagnostics;
};

const rope = () =>
  addTemplate(withBase(base, empty), { name: "Rope", kind: "item", base: trailDocument.templates });

it("adds items to a system without a change to it", () => {
  const { document, templateId } = rope();
  // The system has a rope of its own.
  expect(templateId).toBe("rope_2");
  expect(withoutBase(empty, document)).toEqual({ ...empty, templates: document.templates });
  expect(withoutBase(empty, removeTemplate(document, templateId))).toEqual(empty);
  expect(wrongIn(document)).toEqual([]);
});

it("knows the attributes, tables and dice of its system", () => {
  const { document: start, templateId } = rope();
  const owner = { kind: "template", id: templateId } as const;
  const roll = { name: "Test roll", kind: "roll", source: "d6 + fields.might" } as const;
  const { document, actionId } = addAction(start, roll, { templateId });
  // The roll of the system has an ID like it, and stays apart.
  expect(document.expressions).toHaveLength(1);
  const words = wordsFor(document, { kind: "roll", templateId, actionId });
  expect(words.map(({ label }) => label)).toEqual(expect.arrayContaining(["Might", "Guard"]));
  const { document: next, fieldId } = addField(document, owner, { name: "Omen", kind: "singleChoice" });
  expect(wrongIn(changeOptions(next, owner, fieldId, "omens"))).toEqual([]);
});

it("rolls like an item of its system, with formulas of its own", () => {
  const { document, templateId } = rope();
  const others = rollsOfOthers(withItemsOf(document, base), templateId);
  expect(others.map(({ item, label }) => `${item}: ${label}`)).toContain("Ash spear: Strike");
  const from = others.find(({ label }) => label === "Strike")?.place;
  if (from === undefined) throw new Error("no spear");
  const { document: made, actionId } = addLikeRoll(document, base, templateId, { name: "Swing", from });
  const { templates, expressions } = withoutBase(empty, made);
  expect(templates.map(({ id }) => id)).toEqual(["rope_2"]);
  expect(templates[0]?.grantedActions).toMatchObject([{ id: actionId, label: "Swing", kind: "roll" }]);
  expect(expressions).toMatchObject([
    { id: "swing_formula", source: expect.stringContaining("fields.might") },
  ]);
  expect(wrongIn(made)).toEqual([]);
  const text = addText(made, templateId, "Read the knots");
  expect(wrongIn(text.document)).toEqual([]);
});
