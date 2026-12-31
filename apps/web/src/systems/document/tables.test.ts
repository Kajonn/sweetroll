import { assessDocument } from "@sweetroll/rules/authoring";
import { describe, expect, it } from "vitest";
import { trailDocument } from "../../../tests/support/trail.ts";
import { addCheck, targetOf, withTarget } from "./checks.ts";
import { withSource } from "./edit.ts";
import { changeOptions } from "./kinds.ts";
import { removeCheck, removeDataset } from "./remove.ts";
import {
  addAttribute,
  addColumn,
  addRow,
  addTable,
  attributesOf,
  changeColumnType,
  columnsOf,
  removeColumn,
  removeRow,
  renameColumn,
  setValue,
  usersOfTable,
  withLookup,
} from "./tables.ts";
import type { SystemDocument } from "./types.ts";

const wrong = (document: SystemDocument) => assessDocument(document).assessment.diagnostics;
const tableIn = (document: SystemDocument, id: string) =>
  document.referenceData.find((table) => table.id === id);
const valuesIn = (document: SystemDocument, id: string) =>
  tableIn(document, id)?.records.map(({ values }) => values);
const made = (use: Parameters<typeof addTable>[1]["use"]) =>
  addTable(trailDocument, { name: "Ranks", row: "First", use });

describe("a table to look values up in", () => {
  it("has a column that rows are found by, also in new rows", () => {
    const { document, tableId } = made({ kind: "lookup" });
    let next = addRow(document, tableId, "Second").document;
    const { document: priced, columnId } = addColumn(next, tableId, { name: "Bonus", type: "number" });
    next = setValue(priced, tableId, "second", columnId, 3);
    expect(tableIn(next, tableId)).toMatchObject({
      columns: { number: "number", bonus: "number" },
      keyColumn: "number",
      records: [{ values: { number: 1, bonus: 0 } }, { values: { number: 2, bonus: 3 } }],
    });
    expect(columnsOf(next, tableId).map(({ id, isKey }) => [id, isKey])).toEqual([
      ["number", true],
      ["bonus", false],
    ]);
    expect(wrong(next)).toEqual([]);
    expect(removeDataset(next, tableId)).toEqual(trailDocument);
  });

  it("keeps the formulas that look a column up when it gets another name", () => {
    const { document, tableId } = made({ kind: "lookup" });
    const { document: next } = addColumn(document, tableId, { name: "Bonus", type: "number" });
    const read = withSource(next, "health_ok", `fields.might > lookup("ranks", 1, "bonus")`);
    expect(wrong(read)).toEqual([]);
    expect(usersOfTable(read, tableId)).toEqual(["Badly hurt: rest soon."]);
    const renamed = renameColumn(read, tableId, { from: "bonus", to: "extra" });
    expect(wrong(renamed)).toEqual([]);
    expect(renamed.expressions.find(({ id }) => id === "health_ok")?.source).toContain(`"extra"`);
    const key = renameColumn(renamed, tableId, { from: "number", to: "rank" });
    expect(tableIn(key, tableId)?.keyColumn).toBe("rank");
    expect(wrong(key)).toEqual([]);
  });

  it("finds another column to go by when the first one is gone", () => {
    const { document, tableId } = made({ kind: "lookup" });
    const { document: next } = addColumn(document, tableId, { name: "Bonus", type: "number" });
    expect(tableIn(removeColumn(next, tableId, "number"), tableId)?.keyColumn).toBe("bonus");
    const none = removeColumn(document, tableId, "number");
    expect(tableIn(none, tableId)).toEqual({
      id: tableId,
      label: "Ranks",
      records: [{ id: "first", label: "First", values: {} }],
    });
  });

  it("changes what stands in a column", () => {
    const { document, tableId } = made({ kind: "lookup" });
    const text = changeColumnType(document, tableId, "number", "text");
    expect(valuesIn(text, tableId)).toEqual([{ number: "1" }]);
    expect(valuesIn(changeColumnType(text, tableId, "number", "number"), tableId)).toEqual([{ number: 1 }]);
    expect(valuesIn(changeColumnType(text, tableId, "number", "boolean"), tableId)).toEqual([
      { number: false },
    ]);
  });
});

it("makes the cards of a deck a table for formulas, and back", () => {
  expect(columnsOf(trailDocument, "omens")).toMatchObject([{ id: "text", type: "text", isKey: false }]);
  const next = withLookup(trailDocument, "omens", true);
  expect(tableIn(next, "omens")).toMatchObject({ columns: { text: "text" }, keyColumn: "text" });
  expect(wrong(next)).toEqual([]);
  expect(withLookup(next, "omens", false)).toEqual(trailDocument);
  expect(usersOfTable(trailDocument, "omens")).toEqual(["Omen deck"]);
});

it("holds characters that are ready, with the attributes in which they differ", () => {
  const { document, tableId } = made({ kind: "ready", entityId: "hero" });
  expect(usersOfTable(document, tableId)).toEqual(["Hero"]);
  const attributes = attributesOf(document, tableId);
  expect(attributes.map(({ id }) => id)).toEqual(expect.arrayContaining(["might", "health", "calling"]));
  const pick = (id: string) => attributes.find((column) => column.id === id);
  let next = document;
  for (const id of ["might", "health", "calling"]) {
    const column = pick(id);
    if (column) next = addAttribute(next, tableId, column);
  }
  expect(wrong(next)).toEqual([]);
  const [column] = columnsOf(next, tableId);
  expect(column).toMatchObject({ id: "might", label: "Might", type: "number" });
  expect(columnsOf(next, tableId)[2]?.options?.length).toBeGreaterThan(0);
  next = setValue(next, tableId, "first", "might", 4);
  expect(valuesIn(next, tableId)?.[0]).toMatchObject({ might: 4 });
  expect(wrong(next)).toEqual([]);
});

it("forgets a row that was chosen from the start", () => {
  const hero = { kind: "entity", id: "hero" } as const;
  const { document, tableId } = made({ kind: "list" });
  const from = changeOptions(document, hero, "calling", tableId);
  const chosen: SystemDocument = {
    ...from,
    entities: from.entities.map((entity) => ({
      ...entity,
      fields: entity.fields.map((field) =>
        field.id === "calling" && field.kind === "singleChoice" ? { ...field, default: "first" } : field,
      ),
    })),
  };
  expect(usersOfTable(chosen, tableId)).toContain("Hero: Calling");
  const next = removeRow(addRow(chosen, tableId, "Second").document, tableId, "first");
  expect(next.entities[0]?.fields.find(({ id }) => id === "calling")).toMatchObject({ default: null });
});

describe("checks", () => {
  it("adds one that finds nothing wrong yet, and moves it to an attribute", () => {
    const { document, checkId } = addCheck(trailDocument, { message: "Too heavy!", entityId: "hero" });
    expect(wrong(document)).toEqual([]);
    const check = document.validations.at(-1);
    expect(check && targetOf(document, check)).toBe("hero.hero");
    const moved = withTarget(document, checkId, "hero.might");
    const now = moved.validations.at(-1);
    expect(now && targetOf(moved, now)).toBe("hero.might");
    expect(wrong(moved)).toEqual([]);
    expect(removeCheck(document, checkId)).toEqual(trailDocument);
  });
});
