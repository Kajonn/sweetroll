import { fieldType } from "../fields/registry.ts";
import type { CharacterEntryV1, SystemPackageV1 } from "../package/schema/index.ts";
import { templateKey, validateEntryForSlot } from "./entries.ts";
import { badRequest } from "./runtime-errors.ts";
import type { DefinitionId, RuntimeResult, RuntimeStateV1 } from "./runtime-types.ts";

/** Adding, changing and removing what a character carries. */
export type EntryEdit =
  | { kind: "addEntry"; entry: CharacterEntryV1 }
  | {
      kind: "updateEntry";
      entryId: string;
      /** Merged into the values the entry has. */
      values?: Record<string, unknown> | undefined;
      slotId?: DefinitionId | undefined;
      quantity?: number | undefined;
    }
  | { kind: "removeEntry"; entryId: string };

type EditedEntries = { state: RuntimeStateV1; changedDefinitionIds: DefinitionId[] };

export function editEntry(
  packageValue: SystemPackageV1,
  state: RuntimeStateV1,
  edit: EntryEdit,
): RuntimeResult<EditedEntries> {
  if (edit.kind === "addEntry") return addEntry(packageValue, state, edit.entry);
  const stored = Object.hasOwn(state.entries, edit.entryId) ? state.entries[edit.entryId] : undefined;
  if (stored === undefined) return invalidReference("Character entry not found.");
  if (edit.kind === "removeEntry") {
    const { [edit.entryId]: _removed, ...entries } = state.entries;
    return edited({ ...state, entries }, [stored.slotId]);
  }
  const entry: CharacterEntryV1 = {
    ...stored,
    values: { ...stored.values, ...structuredClone(edit.values ?? {}) },
    slotId: edit.slotId ?? stored.slotId,
    ...(edit.quantity === undefined ? {} : { quantity: edit.quantity }),
  };
  const refused = refusedEntry(packageValue, state, entry);
  if (refused !== null) return refused;
  if (JSON.stringify(entry) === JSON.stringify(stored)) return edited(state, []);
  return edited(
    { ...state, entries: { ...state.entries, [entry.entryId]: entry } },
    entry.slotId === stored.slotId ? [stored.slotId] : [stored.slotId, entry.slotId],
  );
}

function addEntry(
  packageValue: SystemPackageV1,
  state: RuntimeStateV1,
  added: CharacterEntryV1,
): RuntimeResult<EditedEntries> {
  if (Object.hasOwn(state.entries, added.entryId)) {
    return invalidReference("Character entry already exists.");
  }
  const refused = refusedEntry(packageValue, state, added);
  if (refused !== null) return refused;
  const entry = structuredClone(added);
  const key = entry.templateId === null ? null : templateKey(entry);
  const template = packageValue.templates.find((candidate) => candidate.id === key);
  if (template !== undefined) {
    // The entry keeps the template's picture and defaults as they are now.
    if (template.image) entry.image = structuredClone(template.image);
    for (const field of template.fields) {
      if (!Object.hasOwn(entry.values, field.id) && fieldType(field).entryValue && "default" in field) {
        entry.values[field.id] = structuredClone(field.default);
      }
    }
  }
  return edited({ ...state, entries: { ...state.entries, [entry.entryId]: entry } }, [entry.slotId]);
}

function refusedEntry(
  packageValue: SystemPackageV1,
  state: RuntimeStateV1,
  entry: CharacterEntryV1,
): RuntimeResult<never> | null {
  if (entry.quantity !== undefined && (!Number.isSafeInteger(entry.quantity) || entry.quantity < 1)) {
    return badRequest("Entry quantity must be an integer of at least 1.");
  }
  const siblings = Object.values(state.entries).filter(
    (other) => other.slotId === entry.slotId && other.entryId !== entry.entryId,
  ).length;
  const valid = validateEntryForSlot(entry, packageValue.slots, packageValue.templates, siblings);
  return valid.ok ? null : badRequest(valid.message, valid.definitionId);
}

const edited = (state: RuntimeStateV1, changedDefinitionIds: DefinitionId[]) => ({
  ok: true as const,
  value: { state, changedDefinitionIds },
});

const invalidReference = (message: string): RuntimeResult<never> => ({
  ok: false,
  error: { code: "invalid_reference", message },
});
