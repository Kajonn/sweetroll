import type { EntryTemplates } from "@sweetroll/contracts";
import type { ResourceValueV1 } from "@sweetroll/rules/schema";
import type { ViewFieldConstraintsV1 } from "@sweetroll/rules/documents";
import { formatNumber, texts } from "../../i18n/texts.ts";
import { isEmpty, type Shape, valueText } from "../../fields/values.ts";
import type { Entry } from "../../sync/subject.ts";

const t = texts("entries", { times: "× {quantity}", named: "{label} {value}" });

export type Template = EntryTemplates["templates"][number];
export type EntryField = ViewFieldConstraintsV1 & {
  readonly id: string;
  readonly label: string;
  readonly kind: Shape["kind"] | "resource";
};
/** What the rules say of an item. An item that someone made by hand has none. */
export type Definition = { readonly kind: Template["kind"]; readonly fields: readonly EntryField[] };

export function definitionOf(
  { definition, templateId, extensionId }: Entry,
  templates: readonly Template[] = [],
): Definition | undefined {
  if (definition) return definition;
  if (templateId === null) return undefined;
  const found = templates.find((template) => {
    const from = template.source?.kind === "system" ? template.source.extensionId : undefined;
    return template.id === templateId && from === extensionId && template.source?.kind !== "campaign";
  });
  if (found === undefined) return undefined;
  return { kind: found.kind, fields: fieldsOfTemplate(found) };
}

/** The fields that a person fills in. The rules work out the others. */
export const fieldsOfTemplate = ({ fields }: Pick<Template, "fields">) => fields.filter(isStored);

const isStored = <Field extends { kind: string }>(
  field: Field,
): field is Exclude<Field, { kind: "computed" | "image" }> =>
  field.kind !== "computed" && field.kind !== "image";

/** Made by hand: a name with whatever its owner wrote about it. */
export const isPersonal = ({ definition, templateId }: Entry): boolean =>
  definition === undefined && templateId === null;

/** Whether there can be several of it. */
export const isCounted = (entry: Entry, definition: Definition | undefined): boolean =>
  entry.quantity !== undefined ||
  (definition ? definition.kind === "item" : entry.source?.kind !== "campaign" && isPersonal(entry));

const PARTS = 4;
const LENGTH = 40;

/** What stands under the name of an item: how many, what the rules work out, and its values. */
export function detailOf(entry: Entry, definition: Definition | undefined): string {
  const { quantity = 1, derived = [], values } = entry;
  const own = (definition?.fields ?? []).flatMap((field) => {
    const value = values[field.id];
    if (isEmpty(value) || value === false || value === entry.label) return [];
    if (field.kind === "resource") return named(field.label, amountText(value as ResourceValueV1));
    return value === true ? field.label : named(field.label, valueText(field, value));
  });
  const parts = [
    ...(quantity > 1 ? [t("times", { quantity })] : []),
    ...derived.map(({ label, value }) => named(label, valueText({}, value))),
    ...own,
  ];
  if (isPersonal(entry) && typeof values.description === "string") parts.push(values.description);
  return parts
    .filter((part) => part !== "")
    .map((part) => (part.length > LENGTH ? `${part.slice(0, LENGTH - 1).trimEnd()}…` : part))
    .slice(0, PARTS)
    .join(" · ");
}

export const amountText = ({ current, max }: ResourceValueV1): string =>
  `${formatNumber(current)}/${formatNumber(max)}`;

const named = (label: string, value: string): string => t("named", { label, value });
