import { children, type ExpressionAstV1, parse } from "@sweetroll/rules/formula";
import { withOwnFormulas } from "./actions.ts";
import { showOnSheet, withSheet } from "./add.ts";
import { actionAt, actionsOf, changed, withAction, withActions, withFields } from "./edit.ts";
import { withItemsOf, withoutItemsOf } from "./extension.ts";
import { documentIds, idFor, idsOf } from "./ids.ts";
import { addSection, isShown } from "./sheets.ts";
import type {
  ActionPlace,
  Field,
  GrantedAction,
  GrantedRoll,
  Slot,
  SystemDocument,
  Template,
} from "./types.ts";
import { withFormula } from "./uses.ts";

// Items, the places on a sheet that hold them, and what is special about
// their actions.

export type ItemKind = Template["kind"];

/** Whether a character has somewhere to put an item of this kind. */
export const hasPlace = (document: SystemDocument, kind: ItemKind): boolean =>
  document.slots.some(
    ({ id, accepts }) => accepts.includes(kind) && isShown(document, { kind: "slot", slotId: id }),
  );

/** Adds a place for items and shows it in a section of its own on the sheets of the players' characters. */
export function addSlot(
  document: SystemDocument,
  { name, accepts }: { name: string; accepts: readonly ItemKind[] },
): { document: SystemDocument; slotId: string } {
  const slotId = idFor(name, documentIds(document), "place");
  const slot: Slot = { id: slotId, label: name, accepts: [...accepts] };
  const players = document.entities.filter(({ kind }) => kind !== "npc");
  let next: SystemDocument = { ...document, slots: [...document.slots, slot] };
  for (const { id } of players.length > 0 ? players : document.entities) {
    next = withSheet(next, id);
    const sheet = next.sheets.find(({ targetEntityId }) => targetEntityId === id);
    if (sheet === undefined) continue;
    const made = addSection(next, sheet.id, name);
    next = showOnSheet(made.document, id, { kind: "slot", slotId }, made.sectionId);
  }
  return { document: next, slotId };
}

export const withSlot = (
  document: SystemDocument,
  slotId: string,
  change: (slot: Slot) => Slot,
): SystemDocument => ({ ...document, slots: changed(document.slots, slotId, change) });

export const withTemplate = (
  document: SystemDocument,
  templateId: string,
  change: (template: Template) => Template,
): SystemDocument => ({ ...document, templates: changed(document.templates, templateId, change) });

/** The actions of other items that roll, for one that rolls the same way. */
export const rollsOfOthers = (
  { templates }: SystemDocument,
  templateId: string,
): { place: ActionPlace; label: string; item: string }[] =>
  templates
    .filter(({ id }) => id !== templateId)
    .flatMap(({ id, label: item, grantedActions }) =>
      grantedActions
        .filter((action) => action.kind === "roll" && action.nominal !== true)
        .map(({ id: actionId, label }) => ({ place: { templateId: id, actionId }, label, item })),
    );

/** The attributes of the item that a formula reads. */
function readsOfItem(source: string): string[] {
  const parsed = parse(source);
  if (!parsed.ok) return [];
  const found: string[] = [];
  const look = (node: ExpressionAstV1): void => {
    if (node.kind === "reference" && node.scope === "item") found.push(node.id);
    for (const child of children(node)) look(child);
  };
  look(parsed.ast);
  return found;
}

/**
 * Gives an item an action that rolls by the formulas of another one, so that a
 * change to them reaches both. What the formulas read of the item comes along.
 */
export function addSameRoll(
  document: SystemDocument,
  templateId: string,
  { name, from }: { name: string; from: ActionPlace },
): { document: SystemDocument; actionId: string } {
  const action = actionAt(document, from);
  const other = document.templates.find(({ id }) => id === from.templateId);
  if (action?.kind !== "roll" || other === undefined) return { document, actionId: "" };
  const actionId = idFor(name, idsOf(actionsOf(document, templateId)), "action");
  const start = `${action.label}: `;
  const { outputTemplate } = action;
  const same: GrantedRoll = {
    ...action,
    id: actionId,
    label: name,
    outputTemplate: outputTemplate.startsWith(start)
      ? `${name}: ${outputTemplate.slice(start.length)}`
      : outputTemplate,
  };
  const bands = [...(action.outcomes ?? []), ...(action.details ?? [])];
  const formulas = new Set([action.expressionId, ...bands.map(({ expressionId }) => expressionId)]);
  const read = new Set(
    document.expressions.filter(({ id }) => formulas.has(id)).flatMap(({ source }) => readsOfItem(source)),
  );
  let next = withActions(document, templateId, (actions) => [...actions, same]);
  const has = idsOf(document.templates.find(({ id }) => id === templateId)?.fields ?? []);
  for (const field of other.fields)
    if (read.has(field.id) && !has.has(field.id)) next = withCopy(next, templateId, field);
  return { document: next, actionId };
}

/**
 * Gives an item of an extension an action that rolls as another one does now.
 * The formulas are copied, since each belongs to one item there. Outcomes stay
 * behind; the items of extensions have none.
 */
export function addLikeRoll(
  document: SystemDocument,
  base: SystemDocument,
  templateId: string,
  { name, from }: { name: string; from: ActionPlace },
): { document: SystemDocument; actionId: string } {
  const { document: made, actionId } = addSameRoll(withItemsOf(document, base), templateId, { name, from });
  const place = { templateId, actionId };
  const plain = withAction(made, place, (action) => {
    if (action.kind !== "roll") return action;
    const { outcomes: _, details: __, ...rest } = action;
    return rest;
  });
  return { document: withoutItemsOf(withOwnFormulas(plain, place)), actionId };
}

/** A calculated attribute gets a formula of its own, since it belongs to one item. */
function withCopy(document: SystemDocument, templateId: string, field: Field): SystemDocument {
  const add = (document: SystemDocument, field: Field) =>
    withFields(document, { kind: "template", id: templateId }, (fields) => [...fields, field]);
  const id =
    field.kind === "computed"
      ? field.expressionId
      : field.kind === "resource"
        ? field.maxExpressionId
        : undefined;
  const formula = document.expressions.find((expression) => expression.id === id);
  if (formula === undefined) return add(document, field);
  const { context, resultType, source } = formula;
  return withFormula(document, { name: field.label, context, resultType, source }, (rest, expressionId) =>
    add(
      rest,
      field.kind === "computed"
        ? { ...field, expressionId }
        : ({ ...field, maxExpressionId: expressionId } as Field),
    ),
  );
}

/** Adds an action that shows a text and rolls nothing. */
export function addText(
  document: SystemDocument,
  templateId: string,
  name: string,
): { document: SystemDocument; actionId: string } {
  const actionId = idFor(name, idsOf(actionsOf(document, templateId)), "action");
  const formula = { name, context: "roll", resultType: "number", source: "0" } as const;
  const next = withFormula(document, formula, (rest, expressionId) =>
    withActions(rest, templateId, (actions) => [
      ...actions,
      {
        kind: "roll",
        id: actionId,
        label: name,
        expressionId,
        inputs: [],
        outputTemplate: name,
        nominal: true,
      },
    ]),
  );
  return { document: next, actionId };
}

/** Lets an action of an item only show its text, or do what it says again. */
export const withNominal = (document: SystemDocument, place: ActionPlace, only: boolean): SystemDocument =>
  withAction(document, place, (action) => {
    const { nominal: _, ...rest } = action as GrantedAction;
    if (!only) return rest;
    if (rest.kind !== "roll") return { ...rest, nominal: true };
    // Nothing is thrown, so there is nothing to push or to answer.
    const { pushPolicy: __, target: ___, respondsTo: ____, ...said } = rest;
    return { ...said, nominal: true };
  });
