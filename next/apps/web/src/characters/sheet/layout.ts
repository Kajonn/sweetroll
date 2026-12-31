import type { ViewSectionV1 } from "@sweetroll/rules/documents";
import type { ActionElement, FieldElement, ResourceElement, SlotElement } from "../../sync/subject.ts";

// How a section of a system becomes a section of the screen. Small things of
// the same kind that follow each other stand side by side.

export type Block = { readonly id: string } & (
  | { kind: "heading"; text: string; level: 2 | 3 }
  | { kind: "tiles"; fields: readonly FieldElement[] }
  | { kind: "field"; field: FieldElement }
  | { kind: "resource"; resource: ResourceElement }
  | { kind: "actions"; actions: readonly ActionElement[] }
  | { kind: "rolls"; pairs: readonly RolledValue[] }
  | { kind: "slot"; slot: SlotElement; actions: readonly ActionElement[] }
);

/** A number and the roll that is made with it. */
export type RolledValue = { readonly field: FieldElement; readonly action: ActionElement };

const TILE_LENGTH = 60;

/** Whether a value is read at a glance, next to others. */
function isSmall({ fieldKind, constraints, value }: FieldElement): boolean {
  if (fieldKind === "boolean" || fieldKind === "multiChoice" || fieldKind === "image") return false;
  if (fieldKind === "text") return (constraints.maxLength ?? Number.POSITIVE_INFINITY) <= TILE_LENGTH;
  return typeof value !== "string" || value.length <= TILE_LENGTH;
}

export function blocksOf({ label, elements }: ViewSectionV1): Block[] {
  const blocks: Block[] = [];
  for (const [place, element] of elements.entries()) {
    const { id } = element;
    const last = blocks.at(-1);
    switch (element.kind) {
      case "heading":
        // Many systems repeat the name of the section as its first heading.
        if (place > 0 || element.text.trim() !== label.trim()) {
          blocks.push({ id, kind: "heading", text: element.text, level: element.level });
        }
        break;
      case "field":
        // Characters have no pictures in their fields.
        if (element.fieldKind === "image") break;
        if (!isSmall(element)) blocks.push({ id, kind: "field", field: element });
        else if (last?.kind === "tiles")
          blocks[blocks.length - 1] = { ...last, fields: [...last.fields, element] };
        else blocks.push({ id, kind: "tiles", fields: [element] });
        break;
      case "resource":
        blocks.push({ id, kind: "resource", resource: element });
        break;
      case "slot": {
        const own = elements.filter((other) => other.kind === "action" && isOf(element, other));
        blocks.push({ id, kind: "slot", slot: element, actions: own as ActionElement[] });
        break;
      }
      case "action":
        // An action of an item stands with its item.
        if (element.entryId !== undefined) break;
        if (last?.kind === "actions")
          blocks[blocks.length - 1] = { ...last, actions: [...last.actions, element] };
        else blocks.push({ id, kind: "actions", actions: [element] });
    }
  }
  return pairUp(blocks);
}

/**
 * Many systems list a number and then its roll, skill after skill. One number
 * that is followed by one roll shares a line with it.
 */
function pairUp(blocks: readonly Block[]): Block[] {
  const paired: Block[] = [];
  for (const block of blocks) {
    const before = paired.at(-1);
    const pair = before && rolledValue(before, block);
    if (!pair) {
      paired.push(block);
      continue;
    }
    paired.pop();
    const list = paired.at(-1);
    if (list?.kind === "rolls") paired[paired.length - 1] = { ...list, pairs: [...list.pairs, pair] };
    else paired.push({ id: pair.field.id, kind: "rolls", pairs: [pair] });
  }
  return paired;
}

function rolledValue(first: Block, second: Block): RolledValue | undefined {
  if (first.kind !== "tiles" || second.kind !== "actions") return undefined;
  const [field, ...fields] = first.fields;
  const [action, ...actions] = second.actions;
  if (!field || !action || fields.length > 0 || actions.length > 0) return undefined;
  return typeof field.value === "number" && action.actionKind === "roll" ? { field, action } : undefined;
}

const isOf = ({ entries }: SlotElement, { entryId }: ActionElement): boolean =>
  entries.some((entry) => entry.entryId === entryId);
