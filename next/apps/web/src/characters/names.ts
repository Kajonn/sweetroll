import type { CharacterPlay } from "@sweetroll/contracts";
import { texts } from "../i18n/texts.ts";
import { nameKey, type Names } from "../rolls/describe.ts";
import { type ActionElement, elementsOf, fieldsOf, findEntry } from "../sync/subject.ts";
import type { ActivityEvent } from "./activity.ts";
import { definitionOf, type Template } from "./sheet/entries.ts";

const t = texts("names", { ofItem: "{item}: {action}" });

export type View = CharacterPlay["view"];

/** What the sheet calls everything that a roll can read. */
export function namesOf(view: View, action?: ActionElement, templates?: readonly Template[]): Names {
  const entry = action?.entryId === undefined ? undefined : findEntry(view, action.entryId);
  const item = entry && [...(definitionOf(entry, templates)?.fields ?? []), ...(entry.derived ?? [])];
  return new Map([
    ...elementsOf(view).flatMap((element) =>
      element.kind === "resource"
        ? ([
            [element.resourceId, element.label],
            [`${element.resourceId}.current`, element.label],
          ] as const)
        : [],
    ),
    ...fieldsOf(view).map(({ fieldId, label }) => [fieldId, label] as const),
    ...(action?.inputs ?? []).map(({ id, label }) => [nameKey("inputs", id), label] as const),
    ...(item ?? []).map(({ id, label }) => [nameKey("item", id), label] as const),
  ]);
}

/** What a result is called: the action, with the item that it is from. */
export function actionTitle(view: View, actionId: string, entryId?: string): string | undefined {
  const actions = elementsOf(view).filter(
    (element) => element.kind === "action" && element.actionId === actionId,
  ) as ActionElement[];
  const action = actions.find((action) => action.entryId === entryId) ?? actions[0];
  const entry = entryId === undefined ? undefined : findEntry(view, entryId);
  if (action === undefined || entry === undefined || entry.label === action.label) return action?.label;
  return t("ofItem", { item: entry.label, action: action.label });
}

/** What a saved roll is called. Of an item that is gone only the roll's own words are left. */
export function rollTitle(view: View, { roll, payload }: ActivityEvent): string {
  if (roll === undefined) return "";
  const { entryId } = payload as { entryId?: string };
  return actionTitle(view, roll.actionId, entryId) ?? roll.output;
}
