import { formatNumber, texts } from "../../i18n/texts.ts";
import type { Field, FieldKind, Owner, SystemDocument } from "../document/types.ts";
import { inWords, optionsOf } from "../document/words.ts";

export const kindName = texts("attributeKinds", {
  integer: "Whole number",
  decimal: "Decimal number",
  text: "Text",
  singleChoice: "One of several",
  multiChoice: "Several of a list",
  boolean: "Yes or no",
  resource: "Resource",
  computed: "Calculated",
  image: "Picture",
});

/** What a new attribute can be. */
export const KINDS = [
  "integer",
  "text",
  "boolean",
  "singleChoice",
  "multiChoice",
  "resource",
  "computed",
  "decimal",
] as const satisfies readonly FieldKind[];

const t = texts("attributeDetails", {
  range: "{kind}, {min} to {max}",
  calculated: "{kind}: {words}",
  options: "{kind}: {options}",
  more: "{options} and {count} more",
});

const FEW = 3;

/** What stands under the name of an attribute. */
export function detailOf(document: SystemDocument, owner: Owner, field: Field): string {
  const kind = kindName(field.kind);
  const words = (id: string, use: "computed" | "maximum") => {
    const source = document.expressions.find((expression) => expression.id === id)?.source ?? "";
    return inWords(document, { kind: use, owner, fieldId: field.id }, source);
  };
  switch (field.kind) {
    case "integer":
    case "decimal":
      return t("range", { kind, min: formatNumber(field.min), max: formatNumber(field.max) });
    case "resource":
      return t("range", {
        kind,
        min: formatNumber(field.min),
        max:
          field.maxExpressionId === undefined
            ? formatNumber(field.default.max)
            : words(field.maxExpressionId, "maximum"),
      });
    case "computed":
      return t("calculated", { kind, words: words(field.expressionId, "computed") });
    case "singleChoice":
    case "multiChoice": {
      const names = optionsOf(document, field).map(({ label }) => label);
      const options = names.slice(0, FEW).join(", ");
      const count = names.length - FEW;
      return t("options", { kind, options: count > 0 ? t("more", { options, count }) : options });
    }
    default:
      return kind;
  }
}

export const isOnSheet = ({ sheets }: SystemDocument, entityId: string, fieldId: string): boolean =>
  sheets.some(
    ({ targetEntityId, sections }) =>
      targetEntityId === entityId &&
      sections.some(({ elements }) =>
        elements.some(
          (element) =>
            (element.kind === "field" && element.fieldId === fieldId) ||
            (element.kind === "resource" && element.resourceId === fieldId),
        ),
      ),
  );
