import type {
  Action,
  ActionPlace,
  Deck,
  Die,
  Field,
  GrantedAction,
  RollAction,
  SystemDocument,
  ValueType,
} from "./types.ts";
import { showOnSheet } from "./add.ts";
import { actionAt, actionsOf, fieldsOf, withAction, withActions, withSource, without } from "./edit.ts";
import { documentIds, idFor, idsOf } from "./ids.ts";
import {
  type DiceTerm,
  groupsOf,
  readCondition,
  readRoll,
  type Term,
  writeCondition,
  writeRoll,
} from "./roll-terms.ts";
import { entitiesOfAction, formulaUses, withFormula, withoutUnused } from "./uses.ts";

// Making the actions of a system and what they are made of: rolls with their
// outcomes, choices and pushes, changes of resources, decks and dice.

export type NewAction = { readonly name: string } & (
  | { readonly kind: "roll"; readonly source: string }
  | { readonly kind: "resourceBump" | "resourceBatch"; readonly resourceId: string }
  | { readonly kind: "draw" | "shuffle"; readonly deckId: string }
);
type Made = { readonly document: SystemDocument; readonly actionId: string };

/** Adds an action to the system, on the sheet of a kind of character, or to an item. */
export function addAction(
  document: SystemDocument,
  { name, ...wanted }: NewAction,
  { templateId, entityId }: { templateId?: string | undefined; entityId?: string | undefined },
): Made {
  const taken = templateId === undefined ? documentIds(document) : idsOf(actionsOf(document, templateId));
  const id = idFor(name, taken, "action");
  const add = (document: SystemDocument, action: Action | GrantedAction): SystemDocument =>
    withActions(document, templateId, (actions) => [...actions, action]);
  const make = (): SystemDocument => {
    switch (wanted.kind) {
      case "roll": {
        const item = document.templates.find((template) => template.id === templateId)?.label ?? "";
        const formula = { name: `${item} ${name}`, context: "roll", resultType: "number" } as const;
        return withFormula(document, { ...formula, source: wanted.source }, (rest, expressionId) =>
          add(rest, {
            kind: "roll",
            id,
            label: name,
            expressionId,
            inputs: [],
            outputTemplate: `${name}: {total}`,
          }),
        );
      }
      case "resourceBump":
        return add(document, {
          kind: "resourceBump",
          id,
          label: name,
          resourceId: wanted.resourceId,
          operation: { kind: "delta", amount: -1 },
        });
      case "resourceBatch":
        return add(document, {
          kind: "resourceBatch",
          id,
          label: name,
          steps: [{ resourceId: wanted.resourceId, operation: { kind: "reset" } }],
        });
      case "draw":
        return add(document, { kind: "draw", id, label: name, deckId: wanted.deckId, count: 1 });
      default:
        return add(document, { kind: "shuffle", id, label: name, deckId: wanted.deckId });
    }
  };
  const next = make();
  return {
    document: entityId === undefined ? next : showOnSheet(next, entityId, { kind: "action", actionId: id }),
    actionId: id,
  };
}

/** The first roll of someone who makes a system: dice, and an attribute that adds to them. */
export function firstRoll(dice: string, attribute: string | undefined): string {
  if (dice === "pool") return `countSuccesses(dice(${attribute ?? 3}, 6), 6)`;
  return attribute === undefined ? dice : `${dice} + ${attribute}`;
}

const withRollAction = (
  document: SystemDocument,
  place: ActionPlace,
  change: (action: RollAction) => RollAction,
): SystemDocument =>
  withAction(document, place, (action) => (action.kind === "roll" ? change(action) : action));

/** What the formula of a roll says now. */
export function sourceOf(document: SystemDocument, place: ActionPlace): string {
  const action = actionAt(document, place);
  const id = action?.kind === "roll" ? action.expressionId : undefined;
  return document.expressions.find((expression) => expression.id === id)?.source ?? "0";
}

/** Changes the formula of a roll. What a push knows about its dice follows. */
export function withRoll(document: SystemDocument, place: ActionPlace, source: string): SystemDocument {
  const action = actionAt(document, place);
  if (action?.kind !== "roll") return document;
  const next = withSource(document, action.expressionId, source);
  // A formula that is still being written says nothing about its dice yet.
  if (action.pushPolicy === undefined || readRoll(source) === undefined) return next;
  const dice = new Map(groupsOf(source).map((group) => [group.id, group]));
  const groups = action.pushPolicy.groups.flatMap(({ modifiers: _, ...group }) => {
    const modifiers = dice.get(group.groupId)?.modifiers;
    if (modifiers === undefined) return [];
    return [{ ...group, ...(modifiers.length > 0 && { modifiers: [...modifiers] }) }];
  });
  return withRollAction(next, place, ({ pushPolicy, ...rest }) =>
    pushPolicy && groups.length > 0 ? { ...rest, pushPolicy: { ...pushPolicy, groups } } : rest,
  );
}

/** Whether the dice of a formula can be thrown again in a push. */
const canPush = (term: DiceTerm): boolean =>
  "sides" in term.die && !["keepHighest", "keepLowest"].includes(term.counted.kind);

export const hasDiceToPush = (source: string): boolean => {
  const dice = (readRoll(source) ?? []).filter((term) => term.kind === "dice");
  return dice.some(canPush) && dice.every(({ counted }) => !counted.kind.startsWith("keep"));
};

/** Lets the dice of a roll be thrown again, or not any more. The dice need a name for that. */
export function withPush(
  document: SystemDocument,
  place: ActionPlace,
  { allowed, name }: { allowed: boolean; name: string },
): SystemDocument {
  if (!allowed) return withRollAction(document, place, ({ pushPolicy: _, ...rest }) => rest);
  const taken = new Set<string>();
  const terms = (readRoll(sourceOf(document, place)) ?? []).map((term) => {
    if (term.kind !== "dice" || !canPush(term)) return term;
    const group = term.group ?? { id: idFor(name, taken, "dice"), label: name };
    taken.add(group.id);
    return { ...term, group };
  });
  // The first outcome is what someone hopes for, so its number is a success.
  const action = actionAt(document, place);
  const best = action?.kind === "roll" ? action.outcomes?.[0]?.expressionId : undefined;
  const hoped = document.expressions.find(({ id }) => id === best)?.source;
  const condition = hoped === undefined ? undefined : readCondition(hoped);
  const successThreshold =
    condition?.kind === "atLeast" && typeof condition.amount === "number" ? condition.amount : 1;
  const groups = [...taken].map((groupId) => ({ groupId, lockedFaces: [], reportedFaces: [] }));
  const next = withRollAction(document, place, (action) => ({
    ...action,
    pushPolicy: { version: "1.0", maxAttempts: 1, successThreshold, allowOnSuccess: false, groups },
  }));
  return withRoll(next, place, writeRoll(terms));
}

/** Lets one group of dice be thrown again in a push, or leaves it as it is. */
export function withPushedGroup(
  document: SystemDocument,
  place: ActionPlace,
  groupId: string,
  pushed: boolean,
): SystemDocument {
  const next = withRollAction(document, place, (action) => {
    if (action.pushPolicy === undefined) return action;
    const groups = action.pushPolicy.groups.filter((group) => group.groupId !== groupId);
    if (pushed) groups.push({ groupId, lockedFaces: [], reportedFaces: [] });
    return { ...action, pushPolicy: { ...action.pushPolicy, groups } };
  });
  return withRoll(next, place, sourceOf(next, place));
}

export type Bands = "outcomes" | "details";

/** Adds a named result or a named number, which come after the roll. */
export function addBand(
  document: SystemDocument,
  place: ActionPlace,
  list: Bands,
  { name, source }: { name: string; source: string },
): { document: SystemDocument; bandId: string } {
  const action = actionAt(document, place);
  const before = action?.kind === "roll" ? (action[list] ?? []) : [];
  const id = idFor(name, idsOf(before), "result");
  const resultType: ValueType = list === "outcomes" ? "boolean" : "number";
  const formula = { name: `${action?.label ?? ""} ${name}`, context: "outcome", resultType, source } as const;
  const next = withFormula(document, formula, (rest, expressionId) =>
    withRollAction(rest, place, (action) => ({
      ...action,
      [list]: [...(action[list] ?? []), { id, label: name, expressionId }],
    })),
  );
  return { document: next, bandId: id };
}

/** The first outcome is reached with a total, and the last one is everything else. */
export const nextOutcome = (count: number): string =>
  writeCondition(count === 1 ? { kind: "otherwise" } : { kind: "atLeast", amount: 10 });

export function removeBand(
  document: SystemDocument,
  place: ActionPlace,
  list: Bands,
  bandId: string,
): SystemDocument {
  const next = withRollAction(document, place, ({ [list]: bands = [], ...rest }) => {
    const left = without(bands, bandId);
    return left.length > 0 ? { ...rest, [list]: left } : rest;
  });
  return withoutUnused(document, next);
}

export type Input = RollAction["inputs"][number];
export type InputType = Input["valueType"];
export const FIRST_VALUE = { integer: 0, decimal: 0, boolean: false, text: "" } as const;

export function addInput(
  document: SystemDocument,
  place: ActionPlace,
  { name, valueType }: { name: string; valueType: InputType },
): { document: SystemDocument; inputId: string } {
  const action = actionAt(document, place);
  const id = idFor(name, idsOf(action?.kind === "roll" ? action.inputs : []), "choice");
  const input: Input = { id, label: name, valueType, required: false, default: FIRST_VALUE[valueType] };
  const next = withRollAction(document, place, (action) => ({
    ...action,
    inputs: [...action.inputs, input],
  }));
  // A choice is there to change the roll, so it does until the author decides otherwise.
  const terms = readRoll(sourceOf(document, place));
  if (terms === undefined || valueType === "text") return { document: next, inputId: id };
  const term =
    valueType === "boolean"
      ? ({ kind: "bonus", when: `inputs.${id}`, amount: 1 } as const)
      : ({ kind: "value", source: `inputs.${id}`, times: 1 } as const);
  return { document: withRoll(next, place, writeRoll([...terms, term])), inputId: id };
}

/** Takes a choice out, with what it adds to the roll and to its text. */
export function removeInput(document: SystemDocument, place: ActionPlace, inputId: string): SystemDocument {
  const next = withRollAction(document, place, (action) => ({
    ...action,
    inputs: without(action.inputs, inputId),
    outputTemplate: action.outputTemplate.replaceAll(`{inputs.${inputId}}`, ""),
  }));
  const reads = new RegExp(`\\binputs\\.${inputId}\\b`);
  const terms = readRoll(sourceOf(document, place));
  if (terms === undefined) return next;
  const readsIt = (term: Term): boolean => {
    if (term.kind === "bonus") return reads.test(term.when);
    return (term.kind === "value" || term.kind === "formula") && reads.test(term.source);
  };
  const kept = terms.filter((term) => !readsIt(term));
  return kept.length === terms.length ? next : withRoll(next, place, writeRoll(kept));
}

const formulasOf = ({ expressionId, outcomes = [], details = [] }: RollAction): string[] => [
  expressionId,
  ...[...outcomes, ...details].map((band) => band.expressionId),
];

/** The other actions with a formula of this one, which change together with it. */
export function othersOfAction(document: SystemDocument, place: ActionPlace): ActionPlace[] {
  const action = actionAt(document, place);
  if (action?.kind !== "roll") return [];
  const uses = formulaUses(document);
  const others = new Map<string, ActionPlace>();
  for (const { templateId, actionId } of formulasOf(action)
    .flatMap((id) => uses.get(id) ?? [])
    .filter((use) => "actionId" in use))
    if (actionId !== place.actionId || templateId !== place.templateId)
      others.set(`${templateId} ${actionId}`, { templateId, actionId });
  return [...others.values()];
}

/** Gives an action formulas of its own, so that it changes alone. */
export function withOwnFormulas(document: SystemDocument, place: ActionPlace): SystemDocument {
  const action = actionAt(document, place);
  if (action?.kind !== "roll") return document;
  const copied = new Map<string, string>();
  let next = document;
  for (const id of new Set(formulasOf(action))) {
    const expression = document.expressions.find((one) => one.id === id);
    if (expression === undefined) continue;
    const { context, resultType, source } = expression;
    next = withFormula(next, { name: action.label, context, resultType, source }, (rest, copy) => {
      copied.set(id, copy);
      return rest;
    });
  }
  const own = <One extends { expressionId: string }>(one: One): One => ({
    ...one,
    expressionId: copied.get(one.expressionId) ?? one.expressionId,
  });
  return withRollAction(next, place, (action) => ({
    ...own(action),
    ...(action.outcomes && { outcomes: action.outcomes.map(own) }),
    ...(action.details && { details: action.details.map(own) }),
  }));
}

export type Resource = Extract<Field, { kind: "resource" }>;

/** The resources that an action can change: those of all kinds of character that have it, or of its item. */
export function resourcesFor(
  document: SystemDocument,
  {
    templateId,
    actionId,
    entityId,
  }: { templateId?: string | undefined; actionId?: string | undefined; entityId?: string | undefined },
): Resource[] {
  const isResource = (field: Field) => field.kind === "resource";
  if (templateId !== undefined)
    return fieldsOf(document, { kind: "template", id: templateId }).filter(isResource);
  const all = document.entities.map(({ id }) => id);
  const ids = entityId ? [entityId] : actionId === undefined ? all : entitiesOfAction(document, actionId);
  const found = new Map<string, Resource>();
  for (const id of ids)
    for (const field of fieldsOf(document, { kind: "entity", id }).filter(isResource))
      if (!found.has(field.id)) found.set(field.id, field);
  return [...found.values()];
}

/** Adds a deck with a table of its own for the cards. */
export function addDeck(
  document: SystemDocument,
  { name, cards, card }: { name: string; cards: string; card: string },
): { document: SystemDocument; deckId: string } {
  const taken = documentIds(document);
  const deckId = idFor(name, taken, "deck");
  const datasetId = idFor(cards, new Set([...taken, deckId]), "cards");
  const deck: Deck = { id: deckId, label: name, datasetId };
  const table = {
    id: datasetId,
    label: cards,
    records: [{ id: idFor(card, new Set(), "card"), label: card, values: {} }],
  };
  return {
    document: {
      ...document,
      decks: [...(document.decks ?? []), deck],
      referenceData: [...document.referenceData, table],
    },
    deckId,
  };
}

/** Adds a die whose sides count as 1, 2, 3 and so on. */
export function addDie(
  document: SystemDocument,
  { name, sides }: { name: string; sides: number },
): { document: SystemDocument; dieId: string } {
  const id = idFor(name, documentIds(document), "die");
  const die: Die = {
    id,
    label: name,
    faces: Array.from({ length: sides }, (_, index) => ({ value: index + 1 })),
  };
  return { document: { ...document, dice: [...(document.dice ?? []), die] }, dieId: id };
}

export function removeDie(document: SystemDocument, dieId: string): SystemDocument {
  const { dice = [], ...rest } = document;
  const left = without(dice, dieId);
  return left.length > 0 ? { ...rest, dice: left } : rest;
}

/** The symbols on the sides of a die, by the names that formulas count them with. */
export const symbolsOf = ({ faces }: Die): string[] => [
  ...new Set(faces.flatMap(({ symbols = {} }) => Object.keys(symbols))),
];

type Symbols = NonNullable<Die["faces"][number]["symbols"]>;

/** Reads "hit, hit, crit×3" as how often each symbol stands on a side. */
export function readSymbols(text: string): Symbols {
  const found: Record<string, number> = {};
  for (const word of text.split(/[\s,;]+/)) {
    const [, name = "", times = "1"] = /^(.*?)(?:[×*](\d+))?$/.exec(word) ?? [];
    if (name === "") continue;
    const id = idFor(name, new Set(), "symbol");
    found[id] = Math.min(100, (found[id] ?? 0) + Math.max(1, Number(times)));
  }
  return found;
}

export const writeSymbols = (symbols: Symbols = {}): string =>
  Object.entries(symbols)
    .map(([id, times]) => (times === 1 ? id : `${id}×${times}`))
    .join(", ");
