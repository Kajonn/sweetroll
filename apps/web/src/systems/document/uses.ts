import type { ActionPlace, Context, GrantedAction, Owner, SystemDocument, ValueType } from "./types.ts";
import { documentIds, idFor } from "./ids.ts";
import { changed } from "./edit.ts";

// What a formula is for. A formula is a thing of its own in a document, and
// more than one place may use it.

export type Use =
  | { readonly kind: "computed" | "maximum"; readonly owner: Owner; readonly fieldId: string }
  | ({ readonly kind: "roll" } & ActionPlace)
  | ({ readonly kind: "outcomes" | "details"; readonly bandId: string } & ActionPlace)
  | { readonly kind: "check"; readonly validationId: string };

/** Every place that uses a formula, by the ID of the formula. */
export function formulaUses(document: SystemDocument): ReadonlyMap<string, readonly Use[]> {
  const uses = new Map<string, Use[]>();
  const add = (expressionId: string, use: Use) =>
    uses.set(expressionId, [...(uses.get(expressionId) ?? []), use]);
  const addFields = (owner: Owner, fields: SystemDocument["entities"][number]["fields"]) => {
    for (const field of fields) {
      if (field.kind === "computed") add(field.expressionId, { kind: "computed", owner, fieldId: field.id });
      if (field.kind === "resource" && field.maxExpressionId !== undefined)
        add(field.maxExpressionId, { kind: "maximum", owner, fieldId: field.id });
    }
  };
  const addAction = (action: SystemDocument["actions"][number] | GrantedAction, templateId?: string) => {
    if (action.kind !== "roll") return;
    const place = { ...(templateId !== undefined && { templateId }), actionId: action.id };
    add(action.expressionId, { kind: "roll", ...place });
    for (const kind of ["outcomes", "details"] as const)
      for (const band of action[kind] ?? []) add(band.expressionId, { kind, bandId: band.id, ...place });
  };
  for (const { id, fields } of document.entities) addFields({ kind: "entity", id }, fields);
  for (const { id, fields, grantedActions } of document.templates) {
    addFields({ kind: "template", id }, fields);
    for (const action of grantedActions) addAction(action, id);
  }
  for (const action of document.actions) addAction(action);
  for (const { id, expressionId } of document.validations)
    add(expressionId, { kind: "check", validationId: id });
  return uses;
}

/** The kinds of character whose sheets show an action. An action on no sheet belongs to all. */
export function entitiesOfAction(document: SystemDocument, actionId: string): string[] {
  const shown = document.sheets
    .filter(({ sections }) =>
      sections.some(({ elements }) =>
        elements.some((element) => element.kind === "action" && element.actionId === actionId),
      ),
    )
    .map(({ targetEntityId }) => targetEntityId);
  return shown.length > 0 ? [...new Set(shown)] : document.entities.map(({ id }) => id);
}

/** The kinds of character that can carry an item. */
export function entitiesOfTemplate(document: SystemDocument, templateId: string): string[] {
  const kind = document.templates.find(({ id }) => id === templateId)?.kind;
  const slots = new Set(
    document.slots.filter(({ accepts }) => kind !== undefined && accepts.includes(kind)).map(({ id }) => id),
  );
  const shown = document.sheets
    .filter(({ sections }) =>
      sections.some(({ elements }) =>
        elements.some((element) => element.kind === "slot" && slots.has(element.slotId)),
      ),
    )
    .map(({ targetEntityId }) => targetEntityId);
  return [...new Set(shown)];
}

/** The kind of character that a check looks at. */
export function entityOfCheck(document: SystemDocument, validationId: string): string | undefined {
  const check = document.validations.find(({ id }) => id === validationId);
  if (check === undefined) return undefined;
  if (check.targetEntityId !== undefined) return check.targetEntityId;
  const { targetId } = check;
  const owner = document.entities.find(
    ({ id, fields }) => id === targetId || fields.some((field) => field.id === targetId),
  );
  return owner?.id ?? entitiesOfAction(document, targetId)[0];
}

/** The kinds of character whose attributes a formula reads through `fields`. */
export function readersOf(document: SystemDocument, use: Use): string[] {
  switch (use.kind) {
    case "computed":
    case "maximum":
      return use.owner.kind === "entity" ? [use.owner.id] : entitiesOfTemplate(document, use.owner.id);
    case "check":
      return [entityOfCheck(document, use.validationId)].filter((id) => id !== undefined);
    default:
      return use.templateId === undefined
        ? entitiesOfAction(document, use.actionId)
        : entitiesOfTemplate(document, use.templateId);
  }
}

const FALLBACK: Record<ValueType, number | string | boolean> = { number: 0, text: "", boolean: false };

/** Adds a formula and gives its ID to what uses it. */
export function withFormula(
  document: SystemDocument,
  {
    name,
    context,
    resultType,
    source,
  }: { name: string; context: Context; resultType: ValueType; source: string },
  use: (document: SystemDocument, expressionId: string) => SystemDocument,
): SystemDocument {
  const id = idFor(`${name} formula`, documentIds(document), "formula");
  const expression = { id, context, resultType, source, fallback: FALLBACK[resultType] };
  return use({ ...document, expressions: [...document.expressions, expression] }, id);
}

/** What the formula gives. Its value for when it fails follows. */
export const withResultType = (
  document: SystemDocument,
  expressionId: string,
  resultType: ValueType,
): SystemDocument => ({
  ...document,
  expressions: changed(document.expressions, expressionId, (expression) => ({
    ...expression,
    resultType,
    fallback: FALLBACK[resultType],
  })),
});

/** The document without the formulas that nothing uses any more, of those that something used before. */
export function withoutUnused(before: SystemDocument, after: SystemDocument): SystemDocument {
  const [had, has] = [formulaUses(before), formulaUses(after)];
  const expressions = after.expressions.filter(({ id }) => has.has(id) || !had.has(id));
  return expressions.length === after.expressions.length ? after : { ...after, expressions };
}
