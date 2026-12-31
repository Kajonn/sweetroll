import { texts } from "../../i18n/texts.ts";
import type { ActionPlace, Field, Owner, SystemDocument, ValueType } from "./types.ts";
import { actionAt, fieldsOf } from "./edit.ts";
import { readersOf, type Use } from "./uses.ts";

// What a formula can read, by the names that people gave it.

const t = texts("words", {
  highest: "{name}, highest",
  ofItem: "{name} of the item",
  ofTarget: "{name} of the other",
  ofGroup: "{name} of all in {place}",
  countOf: "Number of entries in {place}",
  total: "the total",
  opposed: "the total to answer",
  always: "always",
  isOption: "{name} is {option}",
  and: "and",
  or: "or",
});

export type WordGroup = "attributes" | "item" | "choices" | "target" | "roll" | "slots";
export type Word = {
  readonly group: WordGroup;
  /** As it is written in the formula. */
  readonly source: string;
  readonly label: string;
  readonly type: ValueType;
};

const typeOf = (field: Field): ValueType | undefined => {
  switch (field.kind) {
    case "integer":
    case "decimal":
    case "resource":
      return "number";
    case "boolean":
      return "boolean";
    case "computed":
      return field.valueType;
    case "image":
    case "multiChoice":
      return undefined;
    default:
      return "text";
  }
};

function wordsOfFields(
  fields: readonly Field[],
  scope: "fields" | "item" | "target",
  group: WordGroup,
  name: (label: string) => string = (label) => label,
): Word[] {
  return fields.flatMap((field): Word[] => {
    const type = typeOf(field);
    if (type === undefined) return [];
    const source = `${scope}.${field.id}`;
    if (field.kind !== "resource") return [{ group, source, label: name(field.label), type }];
    return [
      { group, source: `${source}.current`, label: name(field.label), type },
      { group, source: `${source}.max`, label: name(t("highest", { name: field.label })), type },
    ];
  });
}

/** The attributes that several kinds of character share, by the names of the first. */
function shared(document: SystemDocument, entityIds: readonly string[]): readonly Field[] {
  const [first = [], ...others] = entityIds.map((id) => fieldsOf(document, { kind: "entity", id }));
  return first.filter((field) =>
    others.every((fields) => fields.some(({ id, kind }) => id === field.id && kind === field.kind)),
  );
}

function wordsOfSlots(document: SystemDocument, entityId: string): Word[] {
  const shown = new Set(
    document.sheets
      .filter(({ targetEntityId }) => targetEntityId === entityId)
      .flatMap(({ sections }) => sections.flatMap(({ elements }) => elements))
      .flatMap((element) => (element.kind === "slot" ? [element.slotId] : [])),
  );
  return document.slots
    .filter(({ id }) => shown.has(id))
    .flatMap(({ id, label: place, accepts }): Word[] => {
      const inside = document.templates.filter(({ kind }) => accepts.includes(kind));
      const [first, ...others] = inside;
      const numbers = (first?.fields ?? []).filter(
        (field) =>
          typeOf(field) === "number" &&
          field.kind !== "resource" &&
          others.every(({ fields }) =>
            fields.some((other) => other.id === field.id && typeOf(other) === "number"),
          ),
      );
      return [
        { group: "slots", source: `count("${id}")`, label: t("countOf", { place }), type: "number" },
        ...numbers.map(
          (field): Word => ({
            group: "slots",
            source: `sum("${id}", "${field.id}")`,
            label: t("ofGroup", { name: field.label, place }),
            type: "number",
          }),
        ),
      ];
    });
}

const MOST_OPTIONS = 12;

/** Whether someone chose a thing, for what applies only to some characters. */
export function comparisonsFor(document: SystemDocument, use: Use): Word[] {
  const ofFields = (fields: readonly Field[], scope: "fields" | "item"): Word[] =>
    fields.flatMap((field) => {
      if (field.kind !== "singleChoice") return [];
      const options = optionsOf(document, field);
      if (options.length > MOST_OPTIONS) return [];
      return options.map(({ id, label: option }) => ({
        group: scope === "fields" ? ("attributes" as const) : ("item" as const),
        source: `${scope}.${field.id} == "${id}"`,
        label: t("isOption", { name: field.label, option }),
        type: "boolean" as const,
      }));
    });
  const templateId = "owner" in use ? use.owner.id : "templateId" in use ? use.templateId : undefined;
  const item = templateId === undefined ? [] : fieldsOf(document, { kind: "template", id: templateId });
  return [...ofFields(item, "item"), ...ofFields(shared(document, readersOf(document, use)), "fields")];
}

/** What can be chosen: a list of its own, or the rows of a table. */
export const optionsOf = (
  { referenceData }: SystemDocument,
  { options, optionsFrom }: Extract<Field, { kind: "singleChoice" | "multiChoice" }>,
): readonly { readonly id: string; readonly label: string }[] =>
  optionsFrom === undefined ? options : (referenceData.find(({ id }) => id === optionsFrom)?.records ?? []);

const TOTAL: Word = { group: "roll", source: "roll.total", label: t("total"), type: "number" };

/** The attributes of one kind of character or of one item, as its rolls read them. */
export const wordsOf = (document: SystemDocument, owner: Owner): Word[] =>
  owner.kind === "entity"
    ? wordsOfFields(fieldsOf(document, owner), "fields", "attributes")
    : wordsOfFields(fieldsOf(document, owner), "item", "item");

/** Everything that a formula of this use can read. */
export function wordsFor(document: SystemDocument, use: Use): Word[] {
  const readers = readersOf(document, use);
  // The formulas of an item read what someone typed in, and not what follows from other formulas.
  const ofItem = "owner" in use && use.owner.kind === "template";
  const fields = shared(document, readers).filter(({ kind }) => !ofItem || kind !== "computed");
  const own = wordsOfFields(fields, "fields", "attributes");
  if ("owner" in use) {
    if (!ofItem) return [...own, ...wordsOfSlots(document, use.owner.id)];
    return [...wordsOfFields(fieldsOf(document, use.owner), "item", "item"), ...own];
  }
  if (use.kind === "check") return [...own, ...readers.flatMap((id) => wordsOfSlots(document, id))];
  const action = actionAt(document, use);
  const words = [...(use.kind === "roll" ? [] : [TOTAL]), ...own];
  if (use.templateId !== undefined) {
    const owner = { kind: "template", id: use.templateId } as const;
    words.unshift(...wordsOfFields(fieldsOf(document, owner), "item", "item"));
  }
  if (action?.kind !== "roll") return words;
  for (const { id, label, valueType } of action.inputs) {
    const type = valueType === "integer" || valueType === "decimal" ? "number" : valueType;
    words.push({ group: "choices", source: `inputs.${id}`, label, type });
  }
  // A roll that works without another character cannot read one; what follows from it can.
  if (action.target && !(action.target.optional && use.kind === "roll")) {
    const others = shared(document, [action.target.entityId, ...(action.target.otherEntityIds ?? [])]);
    words.push(...wordsOfFields(others, "target", "target", (name) => t("ofTarget", { name })));
  }
  if (action.respondsTo)
    words.push({ group: "target", source: "opposed.total", label: t("opposed"), type: "number" });
  return words;
}

const SIGNS: readonly [RegExp, string][] = [
  [/\s*\*\s*/g, " × "],
  [/\s*\/\s*/g, " ÷ "],
  [/>=/g, "≥"],
  [/<=/g, "≤"],
  [/!=/g, "≠"],
  [/==/g, "="],
  [/ - /g, " − "],
];

/** A formula as people say it, with the names of what it reads. */
export function inWords(document: SystemDocument, use: Use | undefined, source: string): string {
  const known = use === undefined ? [] : wordsFor(document, use);
  const names = new Map(known.map(({ source, label }) => [source, label]));
  for (const { group, source, label } of known)
    if (group === "attributes" || group === "item") names.set(source.replace(/\.current$/, ""), label);
  const quoted = namesOfIds(document, use);
  let words = source.trim();
  if (words === "true") return t("always");
  for (const [text, label] of names) if (text.includes("(")) words = words.replaceAll(text, label);
  words = words.replaceAll(
    /\b(?:fields|item|inputs|target|opposed|roll)\.[a-z][a-z0-9_]*(?:\.(?:current|max))?/g,
    (text) => names.get(text) ?? text,
  );
  words = words.replaceAll(/"([a-z][a-z0-9_]*)"/g, (text, id: string) => quoted.get(id) ?? text);
  for (const [sign, said] of SIGNS) words = words.replaceAll(sign, said);
  return words.replaceAll("&&", t("and")).replaceAll("||", t("or"));
}

/** What stands in quotes in a formula: tables, places, dice and options. */
function namesOfIds(document: SystemDocument, use: Use | undefined): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  const add = (list: readonly { id: string; label: string }[]) => {
    for (const { id, label } of list) names.set(id, `“${label}”`);
  };
  const owners: Owner[] = (use === undefined ? [] : readersOf(document, use)).map((id) => ({
    kind: "entity",
    id,
  }));
  if (use && "templateId" in use && use.templateId) owners.push({ kind: "template", id: use.templateId });
  if (use && "owner" in use) owners.push(use.owner);
  for (const field of owners.flatMap((owner) => fieldsOf(document, owner)))
    if (field.kind === "singleChoice" || field.kind === "multiChoice") add(optionsOf(document, field));
  add(document.dice ?? []);
  add(document.slots);
  add(document.referenceData);
  return names;
}

/** What a formula is for, by the names of its places. */
export function nameOfUse(document: SystemDocument, use: Use): string {
  if ("owner" in use) return fieldsOf(document, use.owner).find(({ id }) => id === use.fieldId)?.label ?? "";
  if (use.kind === "check")
    return document.validations.find(({ id }) => id === use.validationId)?.message ?? "";
  const action = actionAt(document, use as ActionPlace);
  if (action === undefined || use.kind === "roll" || action.kind !== "roll") return action?.label ?? "";
  const band = action[use.kind]?.find(({ id }) => id === use.bandId);
  return `${action.label}: ${band?.label ?? ""}`;
}

/** The names of what reads an attribute in a formula. */
export function readersOfField(
  document: SystemDocument,
  owner: Owner,
  fieldId: string,
  uses: ReadonlyMap<string, readonly Use[]>,
): string[] {
  const own = new RegExp(`\\b${owner.kind === "entity" ? "(?:fields|target)" : "item"}\\.${fieldId}\\b`);
  const names = document.expressions.flatMap(({ id, source }) => {
    const places = uses.get(id) ?? [];
    const reads =
      own.test(source) &&
      places.some((use) =>
        owner.kind === "entity"
          ? readersOf(document, use).includes(owner.id) || /\btarget\./.test(source)
          : ("owner" in use && use.owner.id === owner.id) ||
            ("templateId" in use && use.templateId === owner.id),
      );
    const sums = owner.kind === "template" && source.includes(`"${fieldId}"`);
    return reads || sums ? places.map((use) => nameOfUse(document, use)) : [];
  });
  return [...new Set(names)].filter((name) => name !== "");
}
