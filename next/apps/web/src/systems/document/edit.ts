import type { ActionPlace, Field, GrantedAction, Owner, SystemDocument, Template } from "./types.ts";

// Changes to a document. Every one gives a new document and leaves the old one
// as it was; what is not changed stays the same object.

type Named = { readonly id: string };

export const changed = <One extends Named>(
  list: readonly One[],
  id: string,
  change: (one: One) => One,
): One[] => list.map((one) => (one.id === id ? change(one) : one));

export const without = <One extends Named>(list: readonly One[], id: string): One[] =>
  list.filter((one) => one.id !== id);

/** The list with one thing at another place. */
export function moved<One>(list: readonly One[], from: number, to: number): One[] {
  const rest = list.filter((_, index) => index !== from);
  return [...rest.slice(0, to), list[from] as One, ...rest.slice(to)];
}

export const fieldsOf = (document: SystemDocument, { kind, id }: Owner): readonly Field[] =>
  (kind === "entity" ? document.entities : document.templates).find((one) => one.id === id)?.fields ?? [];

export function withFields(
  document: SystemDocument,
  { kind, id }: Owner,
  change: (fields: Field[]) => Field[],
): SystemDocument {
  const update = <One extends { id: string; fields: Field[] }>(list: One[]) =>
    changed(list, id, (one) => ({ ...one, fields: change(one.fields) }));
  return kind === "entity"
    ? { ...document, entities: update(document.entities) }
    : { ...document, templates: update(document.templates) };
}

export const withField = (
  document: SystemDocument,
  owner: Owner,
  id: string,
  change: (field: Field) => Field,
): SystemDocument => withFields(document, owner, (fields) => changed(fields, id, change));

type AnyAction = SystemDocument["actions"][number] | GrantedAction;

export const actionsOf = (document: SystemDocument, templateId: string | undefined): readonly AnyAction[] =>
  templateId === undefined
    ? document.actions
    : (document.templates.find(({ id }) => id === templateId)?.grantedActions ?? []);

export const actionAt = (
  document: SystemDocument,
  { templateId, actionId }: ActionPlace,
): AnyAction | undefined => actionsOf(document, templateId).find(({ id }) => id === actionId);

export function withActions(
  document: SystemDocument,
  templateId: string | undefined,
  change: (actions: AnyAction[]) => AnyAction[],
): SystemDocument {
  // An item has only actions of the kinds that it may have; the editors offer no others.
  if (templateId === undefined)
    return { ...document, actions: change(document.actions) as SystemDocument["actions"] };
  const templates = changed(document.templates, templateId, (template) => ({
    ...template,
    grantedActions: change(template.grantedActions) as GrantedAction[],
  }));
  return { ...document, templates };
}

export const withAction = (
  document: SystemDocument,
  { templateId, actionId }: ActionPlace,
  change: (action: AnyAction) => AnyAction,
): SystemDocument => withActions(document, templateId, (actions) => changed(actions, actionId, change));

export const withSource = (
  document: SystemDocument,
  expressionId: string,
  source: string,
): SystemDocument => ({
  ...document,
  expressions: changed(document.expressions, expressionId, (expression) => ({ ...expression, source })),
});

/** Gives an item the picture that the server has now. */
export const withPicture = <Document extends { templates: Template[] }>(
  document: Document,
  templateId: string,
  picture: Template["image"] | null,
): Document => ({
  ...document,
  templates: changed(document.templates, templateId, ({ image: _, ...rest }) =>
    picture ? { ...rest, image: picture } : rest,
  ),
});
