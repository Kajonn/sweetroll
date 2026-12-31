import type { CampaignTemplate } from "@sweetroll/contracts";
import { describe, expect, it } from "vitest";
import type { Person } from "../people.ts";
import {
  type Base,
  EMPTY,
  fieldsOf,
  isSameContent,
  NAME,
  QUANTITY,
  READERS,
  readItem,
  readWords,
  sharingOf,
  stepsOf,
  textOf,
} from "./filling.ts";

const BLADE = {
  id: "blade",
  label: "Blade",
  kind: "item",
  fields: [
    { id: "weight", label: "Weight", kind: "integer", default: 1, min: 0, max: 9 },
    { id: "edge", label: "Edge", kind: "text", default: "" },
    { id: "worth", label: "Worth", kind: "computed" },
  ],
  grantedActions: [],
} as unknown as Base;

const ITEM: CampaignTemplate = {
  templateId: "t1",
  campaignId: "g1",
  creatorId: "sanna",
  kind: "item",
  audience: "all_players",
  grants: [],
  status: "active",
  revision: 3,
  contentRevision: 2,
  content: {
    name: "The miller's knife",
    defaultQuantity: 1,
    defaultValues: { weight: 2 },
    base: { versionId: "v", packageChecksum: "sha256:0", templateId: "blade" },
  },
  createdAt: "2026-06-02T12:00:00.000Z",
  updatedAt: "2026-06-02T12:00:00.000Z",
};

const PEOPLE: readonly Person[] = [
  { userId: "sanna", name: "Sanna", role: "owner", generation: 1 },
  { userId: "mika", name: "Mika", role: "player", generation: 2 },
  { userId: "noor", name: "Noor", role: "player", generation: 1 },
];
const fields = fieldsOf(BLADE);

describe("what someone fills in for a campaign item", () => {
  it("needs a name, and a whole number of things", () => {
    expect(Object.keys(readWords(EMPTY).wrong)).toEqual([NAME]);
    expect(Object.keys(readWords({ ...EMPTY, name: "Rope", quantity: "1.5" }).wrong)).toEqual([QUANTITY]);
    expect(readWords({ ...EMPTY, name: " Rope ", quantity: "20", notes: "Wet." })).toEqual({
      content: { name: "Rope", notes: "Wet.", defaultQuantity: 20 },
      wrong: {},
    });
  });

  it("counts only items", () => {
    const { content, wrong } = readWords({ ...EMPTY, kind: "spell", name: "Frost", quantity: "none" });
    expect([content, wrong]).toEqual([{ name: "Frost" }, {}]);
  });

  it("leaves to the rules what is as they have it", () => {
    expect(fields.map(({ id }) => id)).toEqual(["weight", "edge"]);
    const text = { ...EMPTY, name: "Knife", baseId: "blade" };
    expect(readItem(text, fields, null).content.defaultValues).toBeUndefined();
    const drafts = { weight: "4", edge: "" };
    expect(readItem({ ...text, drafts }, fields, null).content.defaultValues).toEqual({ weight: 4 });
    expect(readItem({ ...text, drafts: { weight: "12" } }, fields, null).wrong).toHaveProperty("weight");
  });

  it("keeps the values that the item has", () => {
    const { content } = readItem(textOf(ITEM), fields, ITEM);
    expect(content.defaultValues).toEqual({ weight: 2 });
    expect(isSameContent(content, ITEM.content)).toBe(true);
    const lighter = readItem({ ...textOf(ITEM), drafts: { weight: "1" } }, fields, ITEM).content;
    expect(lighter.defaultValues).toBeUndefined();
    expect(isSameContent(lighter, ITEM.content)).toBe(false);
  });

  it("asks for a player when it is for selected ones", () => {
    const text = { ...EMPTY, name: "Rope", audience: "selected_players" as const };
    expect(Object.keys(readItem(text, [], null).wrong)).toEqual([READERS]);
    expect(readItem({ ...text, readers: ["mika"] }, [], null).wrong).toEqual({});
  });

  it("names players in the membership that they have", () => {
    const readers = ["mika", "gone"];
    expect(sharingOf({ audience: "selected_players", readers }, PEOPLE)).toEqual({
      audience: "selected_players",
      grants: [{ userId: "mika", generation: 2 }],
    });
    expect(sharingOf({ audience: "gm_only", readers }, PEOPLE).grants).toEqual([]);
  });
});

describe("a change of an item and of who sees it", () => {
  const content = { ...ITEM.content, name: "The cursed knife" };
  const all = sharingOf({ audience: "all_players", readers: [] }, PEOPLE);
  const gms = sharingOf({ audience: "gm_only", readers: [] }, PEOPLE);
  const only = (...readers: string[]) => sharingOf({ audience: "selected_players", readers }, PEOPLE);
  const from = (sharing: typeof all): CampaignTemplate => ({ ...ITEM, ...sharing });
  const steps = (before: typeof all, after: typeof all, next: CampaignTemplate["content"] = content) =>
    stepsOf(from(before), { content: next, sharing: after }, PEOPLE);

  it("sends only what is different", () => {
    expect(steps(all, all, ITEM.content)).toEqual([]);
    expect(steps(all, all)).toEqual([{ content }]);
    expect(steps(all, gms, ITEM.content)).toEqual([{ sharing: gms }]);
    expect(steps(only("mika", "noor"), only("noor", "mika"))).toEqual([{ content }]);
  });

  it("shows nothing to anyone in between who is not to see it", () => {
    expect(steps(gms, all)).toEqual([{ content }, { sharing: all }]);
    expect(steps(all, gms)).toEqual([{ sharing: gms }, { content }]);
    expect(steps(all, only("mika"))).toEqual([{ sharing: only("mika") }, { content }]);
    expect(steps(only("mika"), all)).toEqual([{ content }, { sharing: all }]);
    expect(steps(only("mika"), only("noor"))).toEqual([
      { sharing: gms },
      { content },
      { sharing: only("noor") },
    ]);
  });
});
