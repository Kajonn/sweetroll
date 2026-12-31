import { nameKey, type Names } from "../rolls/describe.ts";
import { type ActionElement, elementsOf, fieldsOf, findEntry } from "../sync/subject.ts";
import type { View } from "./titles.ts";
import { definitionOf, type Template } from "./sheet/entries.ts";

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
