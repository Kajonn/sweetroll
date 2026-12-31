import type { Action, GrantedAction, Owner, RollAction, SystemDocument, Template } from "./types.ts";
import { changed, withAction, withField, withSource } from "./edit.ts";
import { entitiesOfAction, entitiesOfTemplate, entityOfCheck, formulaUses, readersOf } from "./uses.ts";

// Giving an attribute another ID changes it in every formula, sheet and text
// that knows it by the old one.

const rename = (text: string, scope: string, from: string, to: string): string =>
  text.replaceAll(new RegExp(`\\b${scope}\\.${from}\\b`, "g"), `${scope}.${to}`);

type Rename = { readonly from: string; readonly to: string };

export function renameField(document: SystemDocument, owner: Owner, { from, to }: Rename): SystemDocument {
  const next = withField(document, owner, from, (field) => ({ ...field, id: to }));
  return owner.kind === "entity"
    ? renamedForEntity(document, next, owner.id, { from, to })
    : renamedForTemplate(document, next, owner.id, { from, to });
}

function renamedForEntity(
  before: SystemDocument,
  document: SystemDocument,
  entityId: string,
  { from, to }: Rename,
): SystemDocument {
  const uses = formulaUses(before);
  const targets = (action: RollAction | GrantedAction | Action): boolean =>
    action.kind === "roll" &&
    [action.target?.entityId, ...(action.target?.otherEntityIds ?? [])].includes(entityId);
  const aims = (use: { templateId?: string | undefined; actionId?: string }): boolean => {
    const actions =
      use.templateId === undefined
        ? before.actions
        : (before.templates.find(({ id }) => id === use.templateId)?.grantedActions ?? []);
    return actions.some((action) => action.id === use.actionId && targets(action));
  };
  const expressions = document.expressions.map((expression) => {
    const places = uses.get(expression.id) ?? [];
    let { source } = expression;
    if (places.length === 0 || places.some((use) => readersOf(before, use).includes(entityId)))
      source = rename(source, "fields", from, to);
    if (places.some((use) => "actionId" in use && aims(use))) source = rename(source, "target", from, to);
    return source === expression.source ? expression : { ...expression, source };
  });
  const says = <One extends Action | GrantedAction>(action: One, readers: readonly string[]): One =>
    action.kind === "roll" && readers.includes(entityId)
      ? { ...action, outputTemplate: action.outputTemplate.replaceAll(`{fields.${from}}`, `{fields.${to}}`) }
      : action;
  const actions = document.actions.map((action): Action => {
    const readers = entitiesOfAction(before, action.id);
    if (!readers.includes(entityId)) return action;
    if (action.kind === "resourceBump" && action.resourceId === from) return { ...action, resourceId: to };
    if (action.kind === "resourceBatch")
      return {
        ...action,
        steps: action.steps.map((step) => (step.resourceId === from ? { ...step, resourceId: to } : step)),
      };
    return says(action, readers);
  });
  const templates = document.templates.map(
    (template): Template => ({
      ...template,
      grantedActions: template.grantedActions.map((action) =>
        says(action, entitiesOfTemplate(before, template.id)),
      ),
    }),
  );
  const when = <One extends { visibleWhen?: string }>(one: One): One =>
    one.visibleWhen === from ? { ...one, visibleWhen: to } : one;
  const sheets = document.sheets.map((sheet) =>
    sheet.targetEntityId !== entityId
      ? sheet
      : {
          ...sheet,
          sections: sheet.sections.map((section) =>
            when({
              ...section,
              elements: section.elements.map((element) => {
                if (element.kind === "field" && element.fieldId === from)
                  return when({ ...element, fieldId: to });
                if (element.kind === "resource" && element.resourceId === from)
                  return when({ ...element, resourceId: to });
                return when(element);
              }),
            }),
          ),
        },
  );
  const validations = document.validations.map((check) =>
    check.targetId === from && entityOfCheck(before, check.id) === entityId
      ? { ...check, targetId: to }
      : check,
  );
  const presets = before.entities.find(({ id }) => id === entityId)?.presetsFrom;
  const referenceData =
    presets === undefined
      ? document.referenceData
      : changed(document.referenceData, presets, (table) => renamedColumn(table, from, to));
  return { ...document, expressions, actions, templates, sheets, validations, referenceData };
}

function renamedColumn(
  table: SystemDocument["referenceData"][number],
  from: string,
  to: string,
): SystemDocument["referenceData"][number] {
  const key = <Value>(values: Readonly<Record<string, Value>>): Record<string, Value> =>
    Object.fromEntries(Object.entries(values).map(([name, value]) => [name === from ? to : name, value]));
  return {
    ...table,
    ...(table.keyColumn === from && { keyColumn: to }),
    ...(table.columns && { columns: key(table.columns) }),
    records: table.records.map((record) => ({ ...record, values: key(record.values) })),
  };
}

function renamedForTemplate(
  before: SystemDocument,
  document: SystemDocument,
  templateId: string,
  { from, to }: Rename,
): SystemDocument {
  const uses = formulaUses(before);
  const kind = before.templates.find(({ id }) => id === templateId)?.kind;
  // Sums over a slot read an attribute of all its items, so they follow only when no other item has it.
  const alone = !before.templates.some(
    (template) => template.id !== templateId && template.fields.some(({ id }) => id === from),
  );
  const slots = before.slots.filter(({ accepts }) => kind && accepts.includes(kind)).map(({ id }) => id);
  const expressions = document.expressions.map((expression) => {
    const mine = (uses.get(expression.id) ?? []).some(
      (use) =>
        ("templateId" in use && use.templateId === templateId) ||
        ("owner" in use && use.owner.kind === "template" && use.owner.id === templateId),
    );
    let { source } = expression;
    if (mine) source = rename(source, "item", from, to);
    if (alone)
      for (const slot of slots)
        source = source.replaceAll(
          new RegExp(`(\\w+\\(\\s*"${slot}"\\s*,)([^)]*)\\)`, "g"),
          (_, call: string, rest: string) => `${call}${rest.replaceAll(`"${from}"`, `"${to}"`)})`,
        );
    return source === expression.source ? expression : { ...expression, source };
  });
  const templates = changed(document.templates, templateId, (template) => ({
    ...template,
    ...(template.quantityFields && {
      quantityFields: template.quantityFields.map((id) => (id === from ? to : id)),
    }),
    grantedActions: template.grantedActions.map((action) =>
      action.kind === "roll"
        ? { ...action, outputTemplate: action.outputTemplate.replaceAll(`{item.${from}}`, `{item.${to}}`) }
        : action.resourceId === from
          ? { ...action, resourceId: to }
          : action,
    ),
  }));
  return { ...document, expressions, templates };
}

/** Gives a choice before a roll another ID, also in the roll's formulas and in what it says. */
export function renameInput(
  document: SystemDocument,
  place: { templateId?: string | undefined; actionId: string },
  { from, to }: Rename,
): SystemDocument {
  let next = withAction(document, place, (action) =>
    action.kind === "roll"
      ? {
          ...action,
          inputs: changed(action.inputs, from, (input) => ({ ...input, id: to })),
          outputTemplate: action.outputTemplate.replaceAll(`{inputs.${from}}`, `{inputs.${to}}`),
        }
      : action,
  );
  for (const [id, uses] of formulaUses(document)) {
    const mine = uses.some(
      (use) => "actionId" in use && use.actionId === place.actionId && use.templateId === place.templateId,
    );
    const source = document.expressions.find((expression) => expression.id === id)?.source;
    if (mine && source !== undefined) next = withSource(next, id, rename(source, "inputs", from, to));
  }
  return next;
}
