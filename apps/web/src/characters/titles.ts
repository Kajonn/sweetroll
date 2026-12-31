import type { CharacterPlay } from "@sweetroll/contracts";
import { texts } from "../i18n/texts.ts";
import { type ActionElement, elementsOf, findEntry } from "../sync/subject.ts";
import type { ActivityEvent } from "./activity.ts";

const t = texts("titles", { ofItem: "{item}: {action}" });

export type View = CharacterPlay["view"];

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

/** What an action was called when it happened. */
export function saidTitle(payload: ActivityEvent["payload"]): string | undefined {
  const { action, item } = payload as { action?: string; item?: string };
  return action === undefined || item === undefined || item === action
    ? action
    : t("ofItem", { item, action });
}

/** What a saved roll is called: by the sheet as it is now, or as it was then when there is none. */
export function rollTitle(view: View | undefined, { roll, payload }: ActivityEvent): string | undefined {
  if (roll === undefined) return undefined;
  const { entryId } = payload as { entryId?: string };
  return (view && actionTitle(view, roll.actionId, entryId)) ?? saidTitle(payload);
}
