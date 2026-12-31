import type { Entity, Field, FieldKind, Owner, SheetElement, SystemDocument, Template } from "./types.ts";
import { changed, fieldsOf, withFields } from "./edit.ts";
import { documentIds, idFor, idsOf } from "./ids.ts";
import { withFormula } from "./uses.ts";

// New things in a document, filled with what most people would choose.

/** What a new attribute of a kind starts with. A calculated one gets its formula from `addField`. */
/** How far the highest value of a resource can go, until the author says otherwise. */
const ROOM = 999;

export function newField(kind: Exclude<FieldKind, "computed">, id: string, label: string): Field {
  const base = { id, label, required: false };
  switch (kind) {
    case "text":
      return { ...base, kind, default: "", minLength: 0, maxLength: 200 };
    case "integer":
      return { ...base, kind, default: 0, min: 0, max: 20, step: 1 };
    case "decimal":
      return { ...base, kind, default: 0, min: 0, max: 1000, step: 0.1 };
    case "boolean":
      return { ...base, kind, default: false };
    case "singleChoice":
      return { ...base, kind, default: null, options: [{ id: "first", label: "First" }] };
    case "multiChoice":
      return { ...base, kind, default: [], options: [{ id: "first", label: "First" }] };
    case "resource":
      return {
        id,
        label,
        kind,
        default: { current: 10, max: 10 },
        min: 0,
        max: ROOM,
        step: 1,
        resetTo: "max",
      };
    default:
      return { ...base, kind };
  }
}

/** Adds an attribute and shows it on the sheet of its kind of character. */
export function addField(
  document: SystemDocument,
  owner: Owner,
  { name, kind, shown = true }: { name: string; kind: FieldKind; shown?: boolean },
): { document: SystemDocument; fieldId: string } {
  const fieldId = idFor(name, idsOf(fieldsOf(document, owner)), "attribute");
  const add = (document: SystemDocument, field: Field) =>
    withFields(document, owner, (fields) => [...fields, field]);
  const next =
    kind === "computed"
      ? withFormula(document, { name, context: "computed", resultType: "number", source: "0" }, (rest, id) =>
          add(rest, { id: fieldId, label: name, kind, expressionId: id, valueType: "number" }),
        )
      : add(document, newField(kind, fieldId, name));
  if (!shown || owner.kind === "template") return { document: next, fieldId };
  const element = kind === "resource" ? { kind, resourceId: fieldId } : { kind: "field" as const, fieldId };
  return { document: showOnSheet(next, owner.id, element), fieldId };
}

type WithoutId<Element> = Element extends unknown ? Omit<Element, "id"> : never;
export type NewElement = WithoutId<SheetElement>;

export const nameOfElement = (element: NewElement): string => {
  switch (element.kind) {
    case "heading":
      return element.text;
    case "field":
      return element.fieldId;
    case "resource":
      return element.resourceId;
    case "action":
      return element.actionId;
    default:
      return element.slotId;
  }
};

/** Puts something at the end of a sheet, or of one section of it. Without a sheet there is a new one. */
export function showOnSheet(
  document: SystemDocument,
  entityId: string,
  element: NewElement,
  sectionId?: string,
): SystemDocument {
  const ready = withSheet(document, entityId);
  const id = idFor(`${nameOfElement(element)} element`, documentIds(ready), "element");
  const sheet = ready.sheets.find(({ targetEntityId }) => targetEntityId === entityId);
  const wanted = sectionId ?? sheet?.sections.at(-1)?.id;
  const sheets = ready.sheets.map((sheet) => ({
    ...sheet,
    sections: sheet.sections.map((section) =>
      section.id === wanted
        ? { ...section, elements: [...section.elements, { ...element, id } as SheetElement] }
        : section,
    ),
  }));
  return { ...ready, sheets };
}

/** Gives a kind of character a sheet with a section, when it has none. */
export function withSheet(document: SystemDocument, entityId: string): SystemDocument {
  const entity = document.entities.find(({ id }) => id === entityId);
  const sheet = document.sheets.find(({ targetEntityId }) => targetEntityId === entityId);
  if (entity === undefined || (sheet && sheet.sections.length > 0)) return document;
  const taken = documentIds(document);
  const { label } = entity;
  const section = { id: idFor(`${label} section`, taken, "section"), label, elements: [] };
  if (sheet)
    return {
      ...document,
      sheets: changed(document.sheets, sheet.id, (one) => ({ ...one, sections: [section] })),
    };
  const id = idFor(`${label} sheet`, taken, "sheet");
  return {
    ...document,
    sheets: [...document.sheets, { id, label, targetEntityId: entityId, sections: [section] }],
  };
}

export function addEntity(
  document: SystemDocument,
  { name, kind = "playable" }: { name: string; kind?: "playable" | "npc" },
): { document: SystemDocument; entityId: string } {
  const entityId = idFor(name, documentIds(document), "character");
  const entity: Entity = { id: entityId, label: name, ...(kind === "npc" && { kind }), fields: [] };
  return {
    document: withSheet({ ...document, entities: [...document.entities, entity] }, entityId),
    entityId,
  };
}

/** `base` are the items of the system that an extension adds to. They have the same names in formulas. */
export function addTemplate(
  document: SystemDocument,
  { name, kind, base = [] }: { name: string; kind: Template["kind"]; base?: readonly Template[] | undefined },
): { document: SystemDocument; templateId: string } {
  const templateId = idFor(name, new Set([...documentIds(document), ...idsOf(base)]), "item");
  const template: Template = { id: templateId, label: name, kind, fields: [], grantedActions: [] };
  return { document: { ...document, templates: [...document.templates, template] }, templateId };
}
