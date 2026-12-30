import type { CharacterViewV1, ViewElementV1 } from "@sweetroll/rules/documents";
import type { SheetCommand } from "./commands.ts";

type Element<Kind extends ViewElementV1["kind"]> = Extract<ViewElementV1, { kind: Kind }>;
export type FieldElement = Element<"field">;
export type ResourceElement = Element<"resource">;
export type ActionElement = Element<"action">;
export type SlotElement = Element<"slot">;
export type Entry = SlotElement["entries"][number];

/** What a command is about, by the name on the sheet, and what the sheet shows of it. */
export type Subject = {
  readonly label: string;
  readonly value?: FieldElement["value"] | undefined;
  readonly field?: FieldElement;
};

export const elementsOf = (view: CharacterViewV1): ViewElementV1[] =>
  view.sheets.flatMap((sheet) => sheet.sections.flatMap((section) => section.elements));

export function fieldsOf(view: CharacterViewV1): FieldElement[] {
  const onSheet = elementsOf(view).filter((element) => element.kind === "field");
  return [...onSheet, ...(view.completionFields ?? [])];
}

export function findEntry(view: CharacterViewV1, entryId: string): Entry | undefined {
  const slots = elementsOf(view).filter((element) => element.kind === "slot");
  return slots.flatMap(({ entries }) => entries).find((entry) => entry.entryId === entryId);
}

export function findAction(
  view: CharacterViewV1,
  actionId: string,
  entryId: string | undefined,
): ActionElement | undefined {
  return elementsOf(view).find(
    (element) => element.kind === "action" && element.actionId === actionId && element.entryId === entryId,
  ) as ActionElement | undefined;
}

export function subjectOf(view: CharacterViewV1, command: SheetCommand): Subject | undefined {
  switch (command.kind) {
    case "setField": {
      const field = fieldsOf(view).find(({ fieldId }) => fieldId === command.fieldId);
      return field && { label: field.label, value: field.value, field };
    }
    case "bumpResource":
    case "adjustResource":
    case "setResource":
    case "applyRoll": {
      const resource = elementsOf(view).find(
        (element) => element.kind === "resource" && element.resourceId === command.resourceId,
      ) as ResourceElement | undefined;
      return resource && { label: resource.label, value: resource.value.current };
    }
    case "addEntry":
      return { label: command.label };
    case "updateEntry":
    case "removeEntry": {
      const entry = findEntry(view, command.entryId);
      return entry && { label: entry.label };
    }
    case "act":
    case "push": {
      const action = findAction(view, command.actionId, "entryId" in command ? command.entryId : undefined);
      return action && { label: action.label };
    }
  }
}
