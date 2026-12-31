import { assessDocument } from "@sweetroll/rules/authoring";
import { expect, it } from "vitest";
import { trailDocument } from "../../../tests/support/trail.ts";
import { addEntity, addField } from "./add.ts";
import { hide } from "./remove.ts";
import {
  addSection,
  addSheet,
  conditionsFor,
  isShown,
  labelOf,
  missingFor,
  moveInSection,
  moveSheet,
  removeElement,
  removeSection,
  shownWhen,
  toSection,
  withElement,
  withSection,
} from "./sheets.ts";
import type { SystemDocument } from "./types.ts";

const wrong = (document: SystemDocument) => assessDocument(document).assessment.diagnostics;
const sectionOf = (document: SystemDocument, id: string) =>
  document.sheets.flatMap(({ sections }) => sections).find((section) => section.id === id);
const elementIds = (document: SystemDocument, id: string) =>
  sectionOf(document, id)?.elements.map((element) => element.id);

it("knows what stands on a sheet, by its name", () => {
  const names = sectionOf(trailDocument, "body")?.elements.map((element) =>
    labelOf(trailDocument, "hero", element),
  );
  expect(names).toEqual(expect.arrayContaining(["Hero", "Might", "Health", "Test Might"]));
  const gone = { kind: "field", id: "x", fieldId: "gone" } as const;
  expect(labelOf(trailDocument, "hero", gone)).toBe("gone");
});

it("finds what players would look for in vain", () => {
  const might = { kind: "field", fieldId: "might" } as const;
  const home = { thing: { kind: "field", fieldId: "home" }, label: "Home" };
  expect(missingFor(trailDocument, "hero")).toEqual([home]);
  const hidden = hide(trailDocument, "hero", might);
  expect(missingFor(hidden, "hero")).toEqual([{ thing: might, label: "Might" }, home]);
  expect(isShown(hidden, might)).toBe(false);
  // Another kind of character does not miss the actions of the heroes.
  const { document, entityId } = addEntity(trailDocument, { name: "Wolf", kind: "npc" });
  expect(missingFor(document, entityId)).toEqual([]);
});

it("adds sheets and sections", () => {
  const { document, sheetId } = addSheet(trailDocument, {
    name: "Magic",
    entityId: "hero",
    section: "Magic",
  });
  expect(document.sheets.at(-1)).toMatchObject({ id: sheetId, targetEntityId: "hero" });
  const { document: next, sectionId } = addSection(document, sheetId, "Omens");
  expect(next.sheets.at(-1)?.sections.map(({ label }) => label)).toEqual(["Magic", "Omens"]);
  expect(wrong(next)).toEqual([]);
  expect(removeSection(next, sectionId)).toEqual(document);
});

it("moves things within a section and to another one", () => {
  const before = elementIds(trailDocument, "body") ?? [];
  const next = moveInSection(trailDocument, "body", 1, 3);
  expect(elementIds(next, "body")?.slice(1, 4)).toEqual([before[2], before[3], before[1]]);
  const elsewhere = toSection(trailDocument, "show_might", "note_section");
  expect(elementIds(elsewhere, "body")).not.toContain("show_might");
  expect(elementIds(elsewhere, "note_section")).toEqual(["show_notes", "show_might"]);
  expect(toSection(trailDocument, "no_such", "body")).toBe(trailDocument);
  expect(elementIds(removeElement(trailDocument, "show_might"), "body")).not.toContain("show_might");
});

it("shows something only while an attribute is on", () => {
  const { document, fieldId } = addField(
    trailDocument,
    { kind: "entity", id: "hero" },
    { name: "Bold", kind: "boolean" },
  );
  expect(conditionsFor(document, "hero").map(({ id }) => id)).toContain(fieldId);
  let next = withSection(document, "body", (section) => shownWhen(section, fieldId));
  next = withElement(next, "show_grace", (element) => shownWhen(element, fieldId));
  expect(wrong(next)).toEqual([]);
  expect(sectionOf(next, "body")?.visibleWhen).toBe(fieldId);
  next = withSection(next, "body", (section) => shownWhen(section, ""));
  expect(withElement(next, "show_grace", (element) => shownWhen(element, ""))).toEqual(document);
});

it("gives a sheet to another kind of character with only what that kind has", () => {
  const made = addEntity(trailDocument, { name: "Wolf", kind: "npc" });
  const wolf = { kind: "entity", id: made.entityId } as const;
  const { document } = addField(made.document, wolf, { name: "Might", kind: "integer", shown: false });
  const switched = withElement(document, "show_might", (element) => shownWhen(element, "frozen"));
  const next = moveSheet(switched, "main", made.entityId);
  expect(next.sheets[0]?.targetEntityId).toBe(made.entityId);
  expect(wrong(next)).toEqual([]);
  expect(elementIds(next, "body")).toEqual(["h_hero", "show_might", "use_test"]);
  expect(sectionOf(next, "body")?.elements[1]).not.toHaveProperty("visibleWhen");
});
