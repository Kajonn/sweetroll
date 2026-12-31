import { adjusted, assigned, bumped, holds, onStep, type ResourceAmounts } from "../fields/resource-steps.ts";
import type { CharacterViewV1, ViewElementV1, ViewSlotEntryV1 } from "./character-view.ts";

// What a sheet will show once the changes that still wait are saved. Only the
// values that a person changes are worked out; what the rules compute from
// them keeps its last known value until the server answers. Clients load this
// module, so it stays free of the engine.

export type SheetChange =
  | { kind: "setField"; fieldId: string; value: FieldValue }
  | { kind: "bumpResource"; resourceId: string; direction: "up" | "down" }
  | { kind: "adjustResource"; resourceId: string; delta: number }
  | { kind: "setResource"; resourceId: string; current?: number | undefined; max?: number | undefined }
  | {
      kind: "addEntry";
      entryId: string;
      slotId: string;
      templateId: string | null;
      /** What the sheet calls the entry until the server names it. */
      label: string;
      values?: Readonly<Record<string, unknown>> | undefined;
      quantity?: number | undefined;
    }
  | {
      kind: "updateEntry";
      entryId: string;
      slotId?: string | undefined;
      values?: Readonly<Record<string, unknown>> | undefined;
      quantity?: number | undefined;
    }
  | { kind: "removeEntry"; entryId: string };

type FieldElement = Extract<ViewElementV1, { kind: "field" }>;
type ResourceElement = Extract<ViewElementV1, { kind: "resource" }>;
type FieldValue = FieldElement["value"];

/** The view after the changes, in their order. One that cannot succeed changes nothing. */
export function estimate(view: CharacterViewV1, changes: readonly SheetChange[]): CharacterViewV1 {
  return changes.reduce(applied, view);
}

/** The field, resource or entry that a change is about. */
export function changedId(change: SheetChange): string {
  switch (change.kind) {
    case "setField":
      return change.fieldId;
    case "bumpResource":
    case "adjustResource":
    case "setResource":
      return change.resourceId;
    default:
      return change.entryId;
  }
}

function applied(view: CharacterViewV1, change: SheetChange): CharacterViewV1 {
  switch (change.kind) {
    case "setField": {
      const { fieldId, value } = change;
      const set = (field: FieldElement) => (field.fieldId === fieldId ? { ...field, value } : field);
      return {
        ...eachElement(view, (element) => (element.kind === "field" ? set(element) : element)),
        ...(view.completionFields && { completionFields: view.completionFields.map(set) }),
      };
    }
    case "bumpResource":
      return eachResource(view, change.resourceId, (value, limits) =>
        bumped(value, limits, change.direction === "up" ? 1 : -1),
      );
    case "adjustResource":
      return eachResource(view, change.resourceId, (value, limits) =>
        onStep(change.delta, 0, limits.step) ? adjusted(value, limits, change.delta) : value,
      );
    case "setResource":
      return eachResource(view, change.resourceId, (value) => assigned(value, change));
    case "addEntry": {
      const { entryId, templateId, label, values = {}, quantity } = change;
      const entry = { entryId, templateId, label, values, ...(quantity === undefined ? {} : { quantity }) };
      return withEntry(view, change.slotId, entry);
    }
    case "removeEntry":
      return withoutEntry(view, change.entryId, true);
    case "updateEntry":
      return updated(view, change);
  }
}

function eachElement(view: CharacterViewV1, change: (element: ViewElementV1) => ViewElementV1 | undefined) {
  return {
    ...view,
    sheets: view.sheets.map((sheet) => ({
      ...sheet,
      sections: sheet.sections.map((section) => ({
        ...section,
        elements: section.elements.flatMap((element) => change(element) ?? []),
      })),
    })),
  };
}

function eachResource(
  view: CharacterViewV1,
  resourceId: string,
  change: (value: ResourceAmounts, limits: ResourceElement) => ResourceAmounts,
): CharacterViewV1 {
  return eachElement(view, (element) => {
    if (element.kind !== "resource" || element.resourceId !== resourceId) return element;
    const value = change(element.value, element);
    const allowed = holds(value, element) && value.max <= element.max;
    return allowed ? { ...element, value: { ...value } } : element;
  });
}

function withEntry(view: CharacterViewV1, slotId: string, entry: ViewSlotEntryV1): CharacterViewV1 {
  return eachElement(view, (element) => {
    if (element.kind !== "slot" || element.slotId !== slotId) return element;
    if (element.entries.some(({ entryId }) => entryId === entry.entryId)) return element;
    const entries = [...element.entries, entry].sort((a, b) => (a.entryId < b.entryId ? -1 : 1));
    return { ...element, entries };
  });
}

function withoutEntry(view: CharacterViewV1, entryId: string, withActions: boolean): CharacterViewV1 {
  return eachElement(view, (element) => {
    if (element.kind === "action" && element.entryId === entryId) return withActions ? undefined : element;
    if (element.kind !== "slot") return element;
    return { ...element, entries: element.entries.filter((entry) => entry.entryId !== entryId) };
  });
}

function updated(
  view: CharacterViewV1,
  { entryId, slotId, values, quantity }: Extract<SheetChange, { kind: "updateEntry" }>,
): CharacterViewV1 {
  let found: { slotId: string; entry: ViewSlotEntryV1 } | undefined;
  eachElement(view, (element) => {
    const entry = element.kind === "slot" && element.entries.find((one) => one.entryId === entryId);
    if (entry && element.kind === "slot") found = { slotId: element.slotId, entry };
    return element;
  });
  if (found === undefined) return view;
  const entry = {
    ...found.entry,
    values: { ...found.entry.values, ...values },
    ...(quantity === undefined ? {} : { quantity }),
  };
  return withEntry(withoutEntry(view, entryId, false), slotId ?? found.slotId, entry);
}
