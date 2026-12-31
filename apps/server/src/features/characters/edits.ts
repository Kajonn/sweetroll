import type { CharacterMutation } from "@sweetroll/contracts";
import type { EntryEdit, PreparedResolution, RuntimeIntent } from "@sweetroll/rules";
import type { Rejection } from "../../kernel/command.ts";
import { nothingMore, type Resolved, type Step } from "./play.ts";
import { findRoll, type StoredRoll } from "./roll-records.ts";

// Changing what is on a sheet: fields, resources and entries.

export type SheetEdit = Extract<
  RuntimeIntent,
  { kind: "set" | "bump" | "adjust" | "setResource" | EntryEdit["kind"] }
>;

const mutation = ({ after }: Resolved): CharacterMutation => ({
  characterId: after.characterId,
  revision: after.revision,
});

const RESOURCE_ACTIVITY = {
  bump: "character_resource_bumped",
  adjust: "character_resource_adjusted",
  setResource: "character_resource_set",
} as const;
const ENTRY_ACTIVITY = {
  addEntry: "entry_added",
  updateEntry: "entry_updated",
  removeEntry: "entry_removed",
} as const;

/** An entry that came, changed or went, by the name that it has or had. */
export function entryActivity(
  kind: (typeof ENTRY_ACTIVITY)[EntryEdit["kind"]],
  entryId: string,
  { before, after }: Resolved,
  rules: PreparedResolution,
) {
  const entry = after.state.entries[entryId] ?? before.state.entries[entryId];
  const name = entry && rules.entryName(entry);
  // The audit says which one it was, and not what a person wrote.
  return { kind, payload: { entryId, ...(name !== undefined && { name }) }, details: { entryId } };
}

function activityOf(edit: SheetEdit, resolved: Resolved, rules: PreparedResolution) {
  const { changedDefinitionIds } = resolved.resolution;
  switch (edit.kind) {
    case "set":
      return { kind: "character_field_set", payload: { fieldId: edit.fieldId, changedDefinitionIds } };
    case "bump":
    case "adjust":
    case "setResource": {
      const { kind, ...input } = edit;
      return { kind: RESOURCE_ACTIVITY[kind], payload: { ...input, changedDefinitionIds } };
    }
    default: {
      const entryId = edit.kind === "addEntry" ? edit.entry.entryId : edit.entryId;
      return entryActivity(ENTRY_ACTIVITY[edit.kind], entryId, resolved, rules);
    }
  }
}

export const editSheet = (edit: SheetEdit): Step<true, CharacterMutation> => ({
  kind: "character.edit",
  input: edit,
  load: nothingMore,
  intent: () => edit,
  activity: (_extra, resolved, rules) => activityOf(edit, resolved, rules),
  result: mutation,
});

export type ApplyRoll = {
  readonly resourceId: string;
  readonly rollId: string;
  readonly direction: "subtract" | "add";
};

const NOTHING_TO_APPLY: Rejection = {
  ok: false,
  code: "unprocessable",
  message: "Only a roll with a positive total can be applied.",
};

/** Puts a saved roll on a resource. A roll changes nothing until a person does this. */
export function applyRoll(input: ApplyRoll): Step<StoredRoll, CharacterMutation> {
  const { resourceId, rollId, direction } = input;
  const deltaOf = (roll: StoredRoll) => (direction === "add" ? roll.result.total : -roll.result.total);
  return {
    kind: "character.apply_roll",
    input,
    load: (tx, character, { userId }) => findRoll(tx, character, userId, rollId),
    intent: (roll) =>
      roll.result.total > 0 ? { kind: "adjust", resourceId, delta: deltaOf(roll) } : NOTHING_TO_APPLY,
    activity: (roll, { resolution: { changedDefinitionIds } }) => ({
      kind: "character_roll_applied",
      payload: { resourceId, rollId: roll.rollId, direction, delta: deltaOf(roll), changedDefinitionIds },
    }),
    result: mutation,
  };
}
