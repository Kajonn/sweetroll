import type { Field, FieldKind, Owner, SheetElement, SystemDocument, ValueType } from "./types.ts";
import { withField } from "./edit.ts";
import { newField } from "./add.ts";
import { withFormula, withoutUnused, withResultType } from "./uses.ts";

// Making an attribute another kind of thing, or giving it a formula.

/** Makes an attribute another kind of thing. It keeps its name, its ID and its places on the sheets. */
export function changeKind(
  document: SystemDocument,
  owner: Owner,
  fieldId: string,
  kind: FieldKind,
): SystemDocument {
  const fields = (owner.kind === "entity" ? document.entities : document.templates).find(
    ({ id }) => id === owner.id,
  )?.fields;
  const before = fields?.find(({ id }) => id === fieldId);
  if (before === undefined || before.kind === kind) return document;
  const { label } = before;
  const next =
    kind === "computed"
      ? withFormula(
          document,
          { name: label, context: "computed", resultType: "number", source: "0" },
          (rest, expressionId) =>
            withField(rest, owner, fieldId, () => ({
              id: fieldId,
              label,
              kind,
              expressionId,
              valueType: "number",
            })),
        )
      : withField(document, owner, fieldId, () => {
          const fresh = newField(kind, fieldId, label);
          const required = "required" in fresh && "required" in before && { required: before.required };
          const options =
            "options" in fresh && "options" in before
              ? { options: before.options, ...(before.optionsFrom && { optionsFrom: before.optionsFrom }) }
              : {};
          return { ...fresh, ...required, ...options } as Field;
        });
  return withoutUnused(document, owner.kind === "entity" ? shownAs(next, owner.id, fieldId, kind) : next);
}

/** Resources and other attributes stand on a sheet in different ways. */
function shownAs(
  document: SystemDocument,
  entityId: string,
  fieldId: string,
  kind: FieldKind,
): SystemDocument {
  const change = (element: SheetElement): SheetElement => {
    const { id, visibleWhen } = element;
    const rest = { id, ...(visibleWhen !== undefined && { visibleWhen }) };
    if (kind === "resource" && element.kind === "field" && element.fieldId === fieldId)
      return { ...rest, kind: "resource", resourceId: fieldId };
    if (kind !== "resource" && element.kind === "resource" && element.resourceId === fieldId)
      return { ...rest, kind: "field", fieldId };
    return element;
  };
  const sheets = document.sheets.map((sheet) =>
    sheet.targetEntityId === entityId
      ? {
          ...sheet,
          sections: sheet.sections.map((section) => ({
            ...section,
            elements: section.elements.map(change),
          })),
        }
      : sheet,
  );
  return { ...document, sheets };
}

/** What a calculated attribute gives. Its formula has to give the same. */
export function changeValueType(
  document: SystemDocument,
  owner: Owner,
  fieldId: string,
  valueType: ValueType,
): SystemDocument {
  let expressionId: string | undefined;
  const next = withField(document, owner, fieldId, (field) => {
    if (field.kind !== "computed") return field;
    expressionId = field.expressionId;
    return { ...field, valueType };
  });
  return expressionId === undefined ? next : withResultType(next, expressionId, valueType);
}

/** Lets a formula decide the highest value of a resource, or a number again. */
export function changeMaximum(
  document: SystemDocument,
  owner: Owner,
  fieldId: string,
  calculated: boolean,
): SystemDocument {
  if (!calculated) {
    const next = withField(document, owner, fieldId, (field) => {
      if (field.kind !== "resource") return field;
      const { maxExpressionId: _, startFull: __, ...rest } = field;
      return rest;
    });
    return withoutUnused(document, next);
  }
  const field = (owner.kind === "entity" ? document.entities : document.templates)
    .find(({ id }) => id === owner.id)
    ?.fields.find(({ id }) => id === fieldId);
  if (field?.kind !== "resource" || field.maxExpressionId !== undefined) return document;
  const formula = {
    name: `${field.label} max`,
    context: "computed",
    resultType: "number",
    source: String(field.default.max),
  } as const;
  return withFormula(document, formula, (rest, maxExpressionId) =>
    withField(rest, owner, fieldId, (field) =>
      field.kind === "resource" ? { ...field, maxExpressionId, startFull: true } : field,
    ),
  );
}

/** Lets the rows of a table be what can be chosen, or a list again that starts with those rows. */
export const changeOptions = (
  document: SystemDocument,
  owner: Owner,
  fieldId: string,
  datasetId: string | undefined,
): SystemDocument =>
  withField(document, owner, fieldId, (field) => {
    if (field.kind !== "singleChoice" && field.kind !== "multiChoice") return field;
    const { optionsFrom: _, ...rest } = field;
    const nothing = field.kind === "singleChoice" ? { default: null } : { default: [] };
    if (datasetId !== undefined) return { ...rest, ...nothing, options: [], optionsFrom: datasetId } as Field;
    return { ...rest, options: rowsOf(document, field.optionsFrom) } as Field;
  });

const rowsOf = ({ referenceData }: SystemDocument, datasetId: string | undefined) =>
  (referenceData.find(({ id }) => id === datasetId)?.records ?? []).map(({ id, label }) => ({ id, label }));
