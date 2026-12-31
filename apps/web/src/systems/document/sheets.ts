import { type NewElement, nameOfElement } from "./add.ts";
import { changed, moved, without } from "./edit.ts";
import { documentIds, idFor } from "./ids.ts";
import type { Action, Field, Sheet, SheetElement, SheetSection, SystemDocument } from "./types.ts";

// What stands on the sheets, and where.

/** What a sheet shows, without its place there. */
export type Thing = Exclude<NewElement, { kind: "heading" }>;

export const thingOf = ({ id, kind }: Pick<Field, "id" | "kind">): Thing =>
  kind === "resource" ? { kind, resourceId: id } : { kind: "field", fieldId: id };

export const shows = (element: NewElement, thing: Thing): boolean =>
  element.kind === thing.kind && nameOfElement(element) === nameOfElement(thing);

const elementsOf = (document: SystemDocument, entityId: string | undefined): readonly SheetElement[] =>
  document.sheets
    .filter(({ targetEntityId }) => entityId === undefined || targetEntityId === entityId)
    .flatMap(({ sections }) => sections.flatMap(({ elements }) => elements));

/** Whether a sheet of one kind of character shows something, or any sheet at all. */
export const isShown = (document: SystemDocument, thing: Thing, entityId?: string): boolean =>
  elementsOf(document, entityId).some((element) => shows(element, thing));

/** The attributes that something can be shown by: those that are on or off. */
export const conditionsFor = ({ entities }: SystemDocument, entityId: string): readonly Field[] =>
  (entities.find(({ id }) => id === entityId)?.fields ?? []).filter(
    (field) => field.kind === "boolean" || (field.kind === "computed" && field.valueType === "boolean"),
  );

type Named = { readonly thing: Thing; readonly label: string };

/** Whether a kind of character has what an action changes. The other actions are for all. */
function canUse({ entities }: SystemDocument, entityId: string, action: Action): boolean {
  const changes =
    action.kind === "resourceBump" ? [action] : action.kind === "resourceBatch" ? action.steps : [];
  const fields = entities.find(({ id }) => id === entityId)?.fields ?? [];
  return changes.every(({ resourceId }) =>
    fields.some(({ id, kind }) => id === resourceId && kind === "resource"),
  );
}

/** What a sheet of a kind of character can show. */
export function thingsFor(
  document: SystemDocument,
  entityId: string,
): { attributes: Named[]; actions: Named[]; slots: Named[] } {
  const fields = document.entities.find(({ id }) => id === entityId)?.fields ?? [];
  return {
    attributes: fields.map((field) => ({ thing: thingOf(field), label: field.label })),
    actions: document.actions
      .filter((action) => canUse(document, entityId, action))
      .map(({ id, label }) => ({ thing: { kind: "action", actionId: id }, label })),
    slots: document.slots.map(({ id, label }) => ({ thing: { kind: "slot", slotId: id }, label })),
  };
}

export function canShow(document: SystemDocument, entityId: string, thing: Thing): boolean {
  const { attributes, actions, slots } = thingsFor(document, entityId);
  return [...attributes, ...actions, ...slots].some((one) => shows(one.thing, thing));
}

/**
 * What players of a kind of character would look for in vain. Actions and
 * places for items can be meant for another kind, so they count only when they
 * are on no sheet.
 */
export function missingFor(document: SystemDocument, entityId: string): Named[] {
  const { attributes, actions, slots } = thingsFor(document, entityId);
  return [
    ...attributes.filter(({ thing }) => !isShown(document, thing, entityId)),
    ...[...actions, ...slots].filter(({ thing }) => !isShown(document, thing)),
  ];
}

/** What an element is called: the words of a heading, or the name of what it shows. */
export function labelOf(document: SystemDocument, entityId: string, element: SheetElement): string {
  if (element.kind === "heading") return element.text;
  const list: readonly { id: string; label: string }[] =
    element.kind === "action"
      ? document.actions
      : element.kind === "slot"
        ? document.slots
        : (document.entities.find(({ id }) => id === entityId)?.fields ?? []);
  const name = nameOfElement(element);
  return list.find(({ id }) => id === name)?.label ?? name;
}

export function addSheet(
  document: SystemDocument,
  { name, entityId, section }: { name: string; entityId: string; section: string },
): { document: SystemDocument; sheetId: string } {
  const taken = documentIds(document);
  const sheetId = idFor(name, taken, "sheet");
  const id = idFor(section, new Set([...taken, sheetId]), "section");
  const sheet: Sheet = {
    id: sheetId,
    label: name,
    targetEntityId: entityId,
    sections: [{ id, label: section, elements: [] }],
  };
  return { document: { ...document, sheets: [...document.sheets, sheet] }, sheetId };
}

export const withSheetOf = (
  document: SystemDocument,
  sheetId: string,
  change: (sheet: Sheet) => Sheet,
): SystemDocument => ({ ...document, sheets: changed(document.sheets, sheetId, change) });

/** Shows a sheet to another kind of character, with only what that kind has too. */
export function moveSheet(document: SystemDocument, sheetId: string, entityId: string): SystemDocument {
  const has = (element: SheetElement) => element.kind === "heading" || canShow(document, entityId, element);
  const conditions = conditionsFor(document, entityId);
  const when = <One extends { visibleWhen?: string }>(one: One): One => {
    const { visibleWhen, ...rest } = one;
    const stays = visibleWhen === undefined || conditions.some(({ id }) => id === visibleWhen);
    return stays ? one : (rest as One);
  };
  return withSheetOf(document, sheetId, (sheet) => ({
    ...sheet,
    targetEntityId: entityId,
    sections: sheet.sections.map((section) =>
      when({ ...section, elements: section.elements.filter(has).map(when) }),
    ),
  }));
}

export function addSection(
  document: SystemDocument,
  sheetId: string,
  name: string,
): { document: SystemDocument; sectionId: string } {
  const sectionId = idFor(name, documentIds(document), "section");
  const next = withSheetOf(document, sheetId, (sheet) => ({
    ...sheet,
    sections: [...sheet.sections, { id: sectionId, label: name, elements: [] }],
  }));
  return { document: next, sectionId };
}

export const withSection = (
  document: SystemDocument,
  sectionId: string,
  change: (section: SheetSection) => SheetSection,
): SystemDocument => ({
  ...document,
  sheets: document.sheets.map((sheet) =>
    sheet.sections.some(({ id }) => id === sectionId)
      ? { ...sheet, sections: changed(sheet.sections, sectionId, change) }
      : sheet,
  ),
});

export const removeSection = (document: SystemDocument, sectionId: string): SystemDocument => ({
  ...document,
  sheets: document.sheets.map((sheet) => ({ ...sheet, sections: without(sheet.sections, sectionId) })),
});

export const moveInSection = (
  document: SystemDocument,
  sectionId: string,
  from: number,
  to: number,
): SystemDocument =>
  withSection(document, sectionId, (section) => ({
    ...section,
    elements: moved(section.elements, from, to),
  }));

/** Puts an element at the end of another section. */
export function toSection(document: SystemDocument, elementId: string, sectionId: string): SystemDocument {
  const element = elementsOf(document, undefined).find(({ id }) => id === elementId);
  if (element === undefined) return document;
  return withSection(removeElement(document, elementId), sectionId, (section) => ({
    ...section,
    elements: [...section.elements, element],
  }));
}

export const withElement = (
  document: SystemDocument,
  elementId: string,
  change: (element: SheetElement) => SheetElement,
): SystemDocument => ({
  ...document,
  sheets: document.sheets.map((sheet) => ({
    ...sheet,
    sections: sheet.sections.map((section) => ({
      ...section,
      elements: changed(section.elements, elementId, change),
    })),
  })),
});

export const removeElement = (document: SystemDocument, elementId: string): SystemDocument => ({
  ...document,
  sheets: document.sheets.map((sheet) => ({
    ...sheet,
    sections: sheet.sections.map((section) => ({
      ...section,
      elements: without(section.elements, elementId),
    })),
  })),
});

/** Shows something only while an attribute is on, or always. */
export const shownWhen = <One extends SheetElement | SheetSection>(one: One, fieldId: string): One => {
  const { visibleWhen: _, ...rest } = one;
  return (fieldId === "" ? rest : { ...rest, visibleWhen: fieldId }) as One;
};
