import type { ViewElementV1 } from "@sweetroll/rules/documents";
import { expect, it } from "vitest";
import { action, field, PLAY } from "../../testing/sheet.tsx";
import { type Block, blocksOf } from "./layout.ts";

const blocks = (...elements: ViewElementV1[]) => blocksOf({ id: "s", label: "Hero", elements });
const heading = (text: string): ViewElementV1 => ({ kind: "heading", id: text, text, level: 2 });
const kinds = (found: Block[]) => found.map(({ kind }) => kind);

it("puts small values that follow each other side by side", () => {
  const found = blocks(
    field("might", "Might", "integer", 1),
    field("home", "Home", "text", "Mill Lane", { constraints: { maxLength: 40 } }),
    field("notes", "Notes", "text", "Short", { constraints: { maxLength: 2000 } }),
    field("frozen", "Frozen", "boolean", true),
    field("grace", "Grace", "integer", 1),
    field("saying", "Saying", "computed", "x".repeat(61)),
  );
  expect(kinds(found)).toEqual(["tiles", "field", "field", "tiles", "field"]);
  expect(found[0]).toMatchObject({ fields: [{ fieldId: "might" }, { fieldId: "home" }] });
});

it("leaves out a first heading that repeats the section, and pictures", () => {
  expect(blocks(heading("Hero "), field("face", "Face", "image", null))).toEqual([]);
  expect(kinds(blocks(heading("Gifts"), heading("Hero")))).toEqual(["heading", "heading"]);
});

it("puts one number and the one roll after it on a line", () => {
  const found = blocks(
    field("might", "Might", "integer", 1),
    field("grace", "Grace", "integer", 1),
    action("lift", "Lift"),
    field("climb", "Climb", "computed", 2),
    action("climb", "Climb"),
    field("swim", "Swim", "computed", 3),
    action("swim", "Swim"),
    field("home", "Home", "text", "Mill Lane", { constraints: { maxLength: 40 } }),
    action("travel", "Travel"),
    field("luck", "Luck", "integer", 1),
    action("rest", "Rest"),
    action("wake", "Wake"),
  );
  expect(kinds(found)).toEqual(["tiles", "actions", "rolls", "tiles", "actions", "tiles", "actions"]);
  expect(found[2]).toMatchObject({
    pairs: [
      { field: { fieldId: "climb" }, action: { actionId: "climb" } },
      { field: { fieldId: "swim" }, action: { actionId: "swim" } },
    ],
  });
});

it("puts the actions of an item with the item, and the others in rows", () => {
  const [, gear] = PLAY.view.sheets[0]?.sections ?? [];
  const slot = gear?.elements[0] as ViewElementV1;
  const found = blocks(
    slot,
    action("strike", "Strike", { entryId: "e1" }),
    action("camp", "Make camp"),
    action("rest", "Rest"),
  );
  expect(kinds(found)).toEqual(["slot", "actions"]);
  expect(found).toMatchObject([
    { actions: [{ actionId: "strike" }] },
    { actions: [{ actionId: "camp" }, { actionId: "rest" }] },
  ]);
});
