import type {
  CampaignTemplate,
  ProposalContent,
  TemplateAudience,
  TemplateBases,
  TemplateContentInput,
  TemplateGrants,
} from "@sweetroll/contracts";
import { type EntryField, fieldsOfTemplate } from "../../characters/sheet/entries.ts";
import { type Drafts, fieldDraft, readFields } from "../../characters/sheet/EntryFields.tsx";
import { readNumber } from "../../design/numbers.ts";
import { texts } from "../../i18n/texts.ts";
import type { Person } from "../people.ts";

const t = texts("itemFilling", {
  needName: "Give it a name.",
  needQuantity: "Type a whole number from 1.",
  needPlayer: "Choose at least one player.",
});

export type Base = TemplateBases["templates"][number];
export type ItemKind = CampaignTemplate["kind"];

/** An item as someone fills it in, for a campaign or as a proposal. */
export type ItemText = {
  readonly kind: ItemKind;
  readonly name: string;
  readonly description: string;
  readonly notes: string;
  readonly quantity: string;
  /** The item of the rules that it works like, or "" for one with words only. */
  readonly baseId: string;
  /** The values that someone typed. The others are as the base has them. */
  readonly drafts: Drafts;
  readonly audience: TemplateAudience;
  readonly readers: readonly string[];
};

export const EMPTY: ItemText = {
  kind: "item",
  name: "",
  description: "",
  notes: "",
  quantity: "1",
  baseId: "",
  drafts: {},
  audience: "all_players",
  readers: [],
};

export const textOf = ({ kind, content, audience, grants }: CampaignTemplate): ItemText => ({
  kind,
  name: content.name,
  description: content.description ?? "",
  notes: content.notes ?? "",
  quantity: String(content.defaultQuantity ?? 1),
  baseId: content.base?.templateId ?? "",
  drafts: {},
  audience,
  readers: grants.map(({ userId }) => userId),
});

/** The fields of the rules' item that a campaign can give other values. */
export const fieldsOf = (base: Base | undefined): readonly EntryField[] =>
  base === undefined ? [] : fieldsOfTemplate(base);

/** What the fields show: what was typed, or else what the item has. */
export const draftsOf = (
  fields: readonly EntryField[],
  { drafts }: ItemText,
  from: CampaignTemplate | null,
): Drafts =>
  Object.fromEntries(
    fields.map((field) => [field.id, drafts[field.id] ?? fieldDraft(field, givenValue(field, from))]),
  );

const givenValue = (field: EntryField, from: CampaignTemplate | null): unknown => {
  const values = from?.content.defaultValues ?? {};
  return field.id in values ? values[field.id] : (field as { default?: unknown }).default;
};

export type Wrong = Readonly<Record<string, string>>;
type Read<Content> = { readonly content: Content; readonly wrong: Wrong };

/** No field of a system has these IDs. */
export const NAME = " name";
export const QUANTITY = " quantity";
export const READERS = " readers";

/** The words of an item, which are all that a proposal has. */
export function readWords(text: ItemText): Read<ProposalContent> {
  const { kind, description, notes, quantity } = text;
  const name = text.name.trim();
  const count = readNumber(quantity);
  const isCount = count !== null && Number.isSafeInteger(count) && count >= 1;
  return {
    content: {
      name,
      ...(description.trim() !== "" && { description }),
      ...(notes.trim() !== "" && { notes }),
      ...(kind === "item" && count !== null && { defaultQuantity: count }),
    },
    wrong: {
      ...(name === "" && { [NAME]: t("needName") }),
      ...(kind === "item" && !isCount && { [QUANTITY]: t("needQuantity") }),
    },
  };
}

/** Everything of a campaign item. Values that are as the rules have them are left to the rules. */
export function readItem(
  text: ItemText,
  fields: readonly EntryField[],
  from: CampaignTemplate | null,
): Read<TemplateContentInput> {
  const words = readWords(text);
  const { values, errors } = readFields(fields, draftsOf(fields, text, from));
  const own = fields.filter(
    (field) =>
      JSON.stringify(values[field.id] ?? null) !==
      JSON.stringify((field as { default?: unknown }).default ?? null),
  );
  const defaultValues = Object.fromEntries(own.map(({ id }) => [id, values[id]]));
  const needsReader = text.audience === "selected_players" && text.readers.length === 0;
  return {
    content: { ...words.content, ...(own.length > 0 && { defaultValues }) },
    wrong: { ...words.wrong, ...errors, ...(needsReader && { [READERS]: t("needPlayer") }) },
  };
}

/** Whether two contents say the same, whatever the order of their parts. */
export function isSameContent(one: TemplateContentInput, other: TemplateContentInput): boolean {
  const parts = ({
    name,
    description = "",
    notes = "",
    defaultQuantity = 1,
    defaultValues = {},
  }: typeof one) =>
    JSON.stringify([name, description, notes, defaultQuantity, Object.entries(defaultValues).sort()]);
  return parts(one) === parts(other);
}

export type Sharing = { readonly audience: TemplateAudience; readonly grants: TemplateGrants };
type Step = { readonly sharing: Sharing } | { readonly content: TemplateContentInput };

/** Who is named, in the membership that they have now. */
export const sharingOf = (
  { audience, readers }: Pick<ItemText, "audience" | "readers">,
  people: readonly Person[],
): Sharing => ({
  audience,
  grants:
    audience === "selected_players"
      ? people.flatMap(({ userId, generation }) => (readers.includes(userId) ? [{ userId, generation }] : []))
      : [],
});

/**
 * A change in steps, since an item and who sees it are saved one after the
 * other. In between, nobody sees what is not for them: who is no longer to see
 * it goes before the item changes, and who is new comes after.
 */
export function stepsOf(
  from: CampaignTemplate,
  { content, sharing }: { content: TemplateContentInput; sharing: Sharing },
  people: readonly Person[],
): readonly Step[] {
  const players = people.filter(({ role }) => role === "player").map(({ userId }) => userId);
  const readersOf = ({ audience, grants }: Sharing): string[] => {
    if (audience === "all_players") return players;
    return audience === "gm_only" ? [] : grants.map(({ userId }) => userId);
  };
  const isShared =
    from.audience === sharing.audience &&
    [...readersOf(from)].sort().join() === [...readersOf(sharing)].sort().join();
  const isSame = isSameContent(from.content, content);
  if (isSame) return isShared ? [] : [{ sharing }];
  if (isShared) return [{ content }];
  const now = readersOf(from);
  const next = readersOf(sharing);
  const staying = next.filter((reader) => now.includes(reader));
  if (staying.length === now.length) return [{ content }, { sharing }];
  if (staying.length === next.length) return [{ sharing }, { content }];
  const audience = staying.length === 0 ? "gm_only" : "selected_players";
  return [{ sharing: sharingOf({ audience, readers: staying }, people) }, { content }, { sharing }];
}
