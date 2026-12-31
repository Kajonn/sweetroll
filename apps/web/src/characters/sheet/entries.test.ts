import { describe, expect, it } from "vitest";
import type { Entry } from "../../sync/subject.ts";
import { type Definition, definitionOf, detailOf, isCounted, type Template } from "./entries.ts";

const entry = (more: Partial<Entry> = {}): Entry => ({
  entryId: "e1",
  templateId: "spear",
  label: "Ash spear",
  values: {},
  ...more,
});
const template = (more: object = {}) =>
  ({
    kind: "item",
    id: "spear",
    label: "Ash spear",
    fields: [
      { kind: "integer", id: "reach", label: "Reach", default: 1 },
      { kind: "computed", id: "harm", label: "Harm" },
    ],
    ...more,
  }) as unknown as Template;

describe("what the rules say of an item", () => {
  it("is what its template says, without the values that the rules work out", () => {
    const found = definitionOf(entry(), [template()]);
    expect(found).toMatchObject({ kind: "item", fields: [{ id: "reach" }] });
    expect(found?.fields).toHaveLength(1);
  });

  it("is from the same extension, or from what came with the item", () => {
    const deep = template({
      kind: "spell",
      source: { kind: "system", templateId: "spear", extensionId: "x1" },
    });
    expect(definitionOf(entry(), [deep])).toBeUndefined();
    expect(definitionOf(entry({ extensionId: "x1" }), [template(), deep])?.kind).toBe("spell");
    // A campaign can have a template of its own under the same ID.
    const own = template({ source: { kind: "campaign", templateId: "spear", revision: 1 } });
    expect(definitionOf(entry(), [own])).toBeUndefined();
    const definition = { kind: "item", fields: [] } as unknown as NonNullable<Entry["definition"]>;
    expect(definitionOf(entry({ definition }), [template()])).toBe(definition);
  });
});

describe("the line under the name of an item", () => {
  const definition = {
    kind: "item",
    fields: [
      { kind: "integer", id: "reach", label: "Reach" },
      { kind: "boolean", id: "drawn", label: "Drawn" },
      { kind: "resource", id: "charge", label: "Charge" },
      {
        kind: "singleChoice",
        id: "wood",
        label: "Wood",
        options: [{ id: "ash", label: "Ash" }],
      },
    ],
  } as unknown as Definition;

  it("has how many there are, what the rules work out, and its values", () => {
    const values = { reach: 2, drawn: false, charge: { current: 1, max: 3 }, wood: "ash" };
    expect(
      detailOf(
        entry({ quantity: 3, values, derived: [{ id: "harm", label: "Harm", value: 6 }] }),
        definition,
      ),
    ).toBe("× 3 · Harm 6 · Reach 2 · Charge 1/3");
    expect(detailOf(entry({ quantity: 1, values: { drawn: true, wood: "ash" } }), definition)).toBe(
      "Drawn · Wood Ash",
    );
  });

  it("has the start of what someone wrote about an item of their own", () => {
    const own = entry({ templateId: null, values: { name: "Button", description: "a ".repeat(40) } });
    expect(detailOf(own, undefined)).toMatch(/^(a )+a…$/);
    expect(detailOf(entry(), undefined)).toBe("");
  });
});

it("counts items, and not what a character knows or can do", () => {
  const kind = (kind: string) => ({ kind, fields: [] }) as unknown as Definition;
  expect(isCounted(entry(), kind("item"))).toBe(true);
  expect(isCounted(entry(), kind("spell"))).toBe(false);
  expect(isCounted(entry({ templateId: null }), undefined)).toBe(true);
  expect(isCounted(entry(), undefined)).toBe(false);
});
