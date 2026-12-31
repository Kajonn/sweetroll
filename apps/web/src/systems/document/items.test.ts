import { assessDocument } from "@sweetroll/rules/authoring";
import { expect, it } from "vitest";
import { trailDocument } from "../../../tests/support/trail.ts";
import { addField, addTemplate } from "./add.ts";
import { actionAt, fieldsOf, withSource, withPicture } from "./edit.ts";
import {
  addSameRoll,
  addSlot,
  addText,
  hasPlace,
  rollsOfOthers,
  withNominal,
  withTemplate,
} from "./items.ts";
import { removeAction, removeSlot, removeTemplate } from "./remove.ts";
import { actionInWords } from "./roll-words.ts";
import { isShown } from "./sheets.ts";
import type { RollAction, SystemDocument } from "./types.ts";

const wrong = (document: SystemDocument) => assessDocument(document).assessment.diagnostics;
const rope = { templateId: "rope" } as const;

it("adds an item and a place for its kind that players see", () => {
  const { document, templateId } = addTemplate(trailDocument, { name: "Wind call", kind: "spell" });
  expect(hasPlace(document, "item")).toBe(true);
  expect(hasPlace(document, "spell")).toBe(false);
  const { document: next, slotId } = addSlot(document, { name: "Spells", accepts: ["spell"] });
  expect(hasPlace(next, "spell")).toBe(true);
  expect(isShown(next, { kind: "slot", slotId }, "hero")).toBe(true);
  expect(wrong(next)).toEqual([]);
  expect(next.sheets[0]?.sections.at(-1)).toMatchObject({ label: "Spells", elements: [{ slotId }] });
  const { sheets, ...rest } = removeTemplate(removeSlot(next, slotId), templateId);
  expect({ ...rest, sheets: trailDocument.sheets }).toEqual(trailDocument);
  expect(sheets[0]?.sections.at(-1)?.elements).toEqual([]);
});

it("gives an item of an extension a name that no item of the system has", () => {
  const { templates } = trailDocument;
  const empty = { ...trailDocument, templates: [] };
  const made = addTemplate(empty, { name: "Rope", kind: "item", base: templates });
  expect(made.templateId).toBe("rope_2");
});

it("lets an item roll by the formulas of another one, with the attributes that they read", () => {
  const strike = { templateId: "spear", actionId: "strike" };
  const { label } = actionAt(trailDocument, strike) as RollAction;
  expect(rollsOfOthers(trailDocument, "rope")).toContainEqual({ place: strike, label, item: "Ash spear" });
  const { expressionId } = actionAt(trailDocument, strike) as RollAction;
  const document = withSource(trailDocument, expressionId, "d20 + item.reach");
  const { document: next, actionId } = addSameRoll(document, "rope", { name: "Lash", from: strike });
  expect(wrong(next)).toEqual([]);
  const lash = actionAt(next, { ...rope, actionId }) as RollAction;
  expect(lash).toMatchObject({ label: "Lash", expressionId });
  expect(lash.outputTemplate).toMatch(/^Lash: /);
  expect(fieldsOf(next, { kind: "template", id: "rope" }).map(({ id }) => id)).toContain("reach");
  // The formulas stay with who had them first.
  expect(removeAction(next, { ...rope, actionId }).expressions).toEqual(document.expressions);
});

it("copies the formula of a calculated attribute that comes along", () => {
  // The spear and the ice axe have one formula for their strikes.
  const weight = (document: SystemDocument, id: string) =>
    addField(document, { kind: "template", id }, { name: "Weight", kind: "computed" });
  const { document, fieldId } = weight(weight(trailDocument, "axe").document, "spear");
  const strike = { templateId: "spear", actionId: "strike" };
  const { expressionId } = actionAt(document, strike) as RollAction;
  const reading = withSource(document, expressionId, `d20 + item.${fieldId}`);
  const { document: next } = addSameRoll(reading, "rope", { name: "Lash", from: strike });
  expect(wrong(next)).toEqual([]);
  expect(next.expressions).toHaveLength(reading.expressions.length + 1);
});

it("lets an action show a text, or roll after all", () => {
  const { document, actionId } = addText(trailDocument, "rope", "Tie a knot");
  const place = { ...rope, actionId };
  const words = (document: SystemDocument) => {
    const action = actionAt(document, place);
    return action && actionInWords(document, action, "rope");
  };
  expect(wrong(document)).toEqual([]);
  expect(words(document)).toBe("Shows a text");
  const rolling = withNominal(document, place, false);
  expect(words(rolling)).not.toBe("Shows a text");
  expect(withNominal(rolling, place, true)).toEqual(document);
  expect(removeAction(document, place)).toEqual(trailDocument);
});

it("takes away what a text cannot have", () => {
  const { document, actionId } = addText(trailDocument, "rope", "Pull");
  const place = { ...rope, actionId };
  const rolling = withTemplate(withNominal(document, place, false), "rope", (item) => ({
    ...item,
    grantedActions: item.grantedActions.map((action) =>
      action.kind === "roll"
        ? { ...action, target: { entityId: "hero", label: "Who" }, respondsTo: true }
        : action,
    ),
  }));
  const action = actionAt(withNominal(rolling, place, true), place);
  expect(action).not.toHaveProperty("target");
  expect(action).not.toHaveProperty("respondsTo");
});

it("puts a picture on an item and takes it away", () => {
  const image = {
    fileId: "00000000-0000-4000-8000-000000000001",
    description: "A rope",
    contentType: "image/png",
    width: 8,
    height: 8,
    sizeBytes: 100,
    checksum: "0".repeat(64),
  } as const;
  const document = withPicture(trailDocument, "rope", image);
  expect(document.templates.find(({ id }) => id === "rope")?.image).toEqual(image);
  expect(withPicture(document, "rope", null)).toEqual(trailDocument);
});
