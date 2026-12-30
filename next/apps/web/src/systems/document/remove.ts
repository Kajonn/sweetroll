import type { ActionPlace, Owner, SheetElement, SystemDocument, Validation } from "./types.ts";
import { withActions, withFields, without } from "./edit.ts";
import { entityOfCheck, withoutUnused } from "./uses.ts";

// Taking something out of a document, together with what only makes sense with
// it: its places on the sheets, its checks and its own formulas. Formulas that
// read it stay as they are, since only a person knows what they should say.

/** Takes elements off the sheets, of one kind of character or of all. */
function withoutElements(
  document: SystemDocument,
  gone: (element: SheetElement) => boolean,
  entityId?: string,
): SystemDocument {
  const sheets = document.sheets.map((sheet) =>
    entityId !== undefined && sheet.targetEntityId !== entityId
      ? sheet
      : {
          ...sheet,
          sections: sheet.sections.map((section) => ({
            ...section,
            elements: section.elements.filter((element) => !gone(element)),
          })),
        },
  );
  return { ...document, sheets };
}

const withoutChecks = (document: SystemDocument, gone: (check: Validation) => boolean): SystemDocument => ({
  ...document,
  validations: document.validations.filter((check) => !gone(check)),
});

/** Shows always what was shown only while this attribute was on. */
function withoutCondition(document: SystemDocument, entityId: string, fieldId: string): SystemDocument {
  const clear = <One extends { visibleWhen?: string }>(one: One): One => {
    if (one.visibleWhen !== fieldId) return one;
    const { visibleWhen: _, ...rest } = one;
    return rest as One;
  };
  const sheets = document.sheets.map((sheet) =>
    sheet.targetEntityId !== entityId
      ? sheet
      : {
          ...sheet,
          sections: sheet.sections.map((section) =>
            clear({ ...section, elements: section.elements.map(clear) }),
          ),
        },
  );
  return { ...document, sheets };
}

/** Takes an action off the sheets of one kind of character. The action stays. */
export const hideAction = (document: SystemDocument, entityId: string, actionId: string): SystemDocument =>
  withoutElements(
    document,
    (element) => element.kind === "action" && element.actionId === actionId,
    entityId,
  );

export function removeAction(
  document: SystemDocument,
  { templateId, actionId }: ActionPlace,
): SystemDocument {
  let next = withActions(document, templateId, (actions) => without(actions, actionId));
  if (templateId === undefined) {
    next = withoutElements(next, (element) => element.kind === "action" && element.actionId === actionId);
    next = withoutChecks(next, ({ targetId }) => targetId === actionId);
  }
  return withoutUnused(document, next);
}

export function removeField(document: SystemDocument, owner: Owner, fieldId: string): SystemDocument {
  let next = withFields(document, owner, (fields) => without(fields, fieldId));
  if (owner.kind === "template") {
    const templates = next.templates.map((template) => {
      if (template.id !== owner.id) return template;
      const { quantityFields, grantedActions, ...rest } = template;
      const counted = quantityFields?.filter((id) => id !== fieldId) ?? [];
      return {
        ...rest,
        ...(counted.length > 0 && { quantityFields: counted }),
        grantedActions: grantedActions.filter(
          (action) => action.kind !== "resourceBump" || action.resourceId !== fieldId,
        ),
      };
    });
    return withoutUnused(document, { ...next, templates });
  }
  const elsewhere = next.entities.some(({ fields }) => fields.some(({ id }) => id === fieldId));
  next = withoutElements(
    next,
    (element) =>
      (element.kind === "field" && element.fieldId === fieldId) ||
      (element.kind === "resource" && element.resourceId === fieldId),
    owner.id,
  );
  next = withoutCondition(next, owner.id, fieldId);
  next = withoutChecks(
    next,
    (check) => check.targetId === fieldId && entityOfCheck(document, check.id) === owner.id,
  );
  if (!elsewhere) next = withoutResource(next, fieldId);
  return withoutUnused(document, next);
}

/** Takes a resource out of the actions that change it. One that changes nothing else goes too. */
function withoutResource(document: SystemDocument, resourceId: string): SystemDocument {
  const empty = document.actions.filter(
    (action) =>
      (action.kind === "resourceBump" && action.resourceId === resourceId) ||
      (action.kind === "resourceBatch" && action.steps.every((step) => step.resourceId === resourceId)),
  );
  const rest = empty.reduce((next, { id }) => removeAction(next, { actionId: id }), document);
  const actions = rest.actions.map((action) =>
    action.kind === "resourceBatch"
      ? { ...action, steps: action.steps.filter((step) => step.resourceId !== resourceId) }
      : action,
  );
  return { ...rest, actions };
}

export const removeTemplate = (document: SystemDocument, templateId: string): SystemDocument =>
  withoutUnused(document, { ...document, templates: without(document.templates, templateId) });

export const removeSlot = (document: SystemDocument, slotId: string): SystemDocument =>
  withoutElements(
    { ...document, slots: without(document.slots, slotId) },
    (element) => element.kind === "slot" && element.slotId === slotId,
  );

export const removeCheck = (document: SystemDocument, validationId: string): SystemDocument =>
  withoutUnused(document, { ...document, validations: without(document.validations, validationId) });

export function removeDeck(document: SystemDocument, deckId: string): SystemDocument {
  const about = document.actions.filter(
    (action) => (action.kind === "draw" || action.kind === "shuffle") && action.deckId === deckId,
  );
  const next = about.reduce((rest, { id }) => removeAction(rest, { actionId: id }), document);
  return { ...next, decks: without(next.decks ?? [], deckId) };
}

/** Choices that came from the table keep its rows as their own. */
export function removeDataset(document: SystemDocument, datasetId: string): SystemDocument {
  const rows =
    document.referenceData
      .find(({ id }) => id === datasetId)
      ?.records.map(({ id, label }) => ({ id, label })) ?? [];
  const keep = <One extends { fields: SystemDocument["entities"][number]["fields"] }>(one: One): One => ({
    ...one,
    fields: one.fields.map((field) => {
      if ((field.kind !== "singleChoice" && field.kind !== "multiChoice") || field.optionsFrom !== datasetId)
        return field;
      const { optionsFrom: _, ...rest } = field;
      return { ...rest, options: rows };
    }),
  });
  const decks = (document.decks ?? []).filter((deck) => deck.datasetId === datasetId);
  const next = decks.reduce((rest, { id }) => removeDeck(rest, id), document);
  return {
    ...next,
    referenceData: without(next.referenceData, datasetId),
    entities: next.entities.map((entity) => {
      const { presetsFrom, ...rest } = keep(entity);
      return presetsFrom === undefined || presetsFrom === datasetId ? rest : { ...rest, presetsFrom };
    }),
    templates: next.templates.map(keep),
  };
}

/** A kind of character goes with its sheets and checks. */
export function removeEntity(document: SystemDocument, entityId: string): SystemDocument {
  const checks = new Set(
    document.validations.filter(({ id }) => entityOfCheck(document, id) === entityId).map(({ id }) => id),
  );
  const next: SystemDocument = {
    ...withoutChecks(document, ({ id }) => checks.has(id)),
    entities: without(document.entities, entityId),
    sheets: document.sheets.filter(({ targetEntityId }) => targetEntityId !== entityId),
    actions: document.actions.map((action) => {
      if (action.kind !== "roll" || action.target === undefined) return action;
      const { target, ...rest } = action;
      const [first, ...others] = [target.entityId, ...(target.otherEntityIds ?? [])].filter(
        (id) => id !== entityId,
      );
      if (first === undefined) return rest;
      const { otherEntityIds: _, ...options } = target;
      return {
        ...action,
        target: { ...options, entityId: first, ...(others.length > 0 && { otherEntityIds: others }) },
      };
    }),
  };
  return withoutUnused(document, next);
}
