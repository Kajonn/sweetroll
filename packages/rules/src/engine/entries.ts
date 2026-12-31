import { fieldType } from "../fields/registry.ts";
import type {
  CharacterEntryV1,
  FieldV1,
  ObjectTemplateV1,
  SlotDefinitionV1,
} from "../package/schema/index.ts";

export const DEFAULT_SLOT_MAX_ENTRIES = 50;

export type EntryValidationCode =
  | "unknown_slot"
  | "kind_not_accepted"
  | "custom_entry_with_actions"
  | "entry_values_invalid"
  | "slot_full";

export type EntryValidationResult =
  | { ok: true }
  | {
      ok: false;
      code: EntryValidationCode;
      message: string;
      definitionId?: string;
    };

export function validateEntryForSlot(
  entry: CharacterEntryV1,
  slots: SlotDefinitionV1[],
  templates: ObjectTemplateV1[],
  siblingCount: number,
): EntryValidationResult {
  if (!isRecord(entry.values)) {
    return invalid("entry_values_invalid", "Entry values must be an object.");
  }
  const slot = slots.find((candidate) => candidate.id === entry.slotId);
  if (slot === undefined) {
    return invalid("unknown_slot", "Entry slot is unknown.", entry.slotId);
  }
  const capacity = slot.maxEntries ?? DEFAULT_SLOT_MAX_ENTRIES;
  if (Math.max(0, siblingCount) >= capacity) {
    return invalid("slot_full", "Slot has reached its maximum entries.", slot.id);
  }
  if (entry.extensionId !== undefined && entry.templateId === null) {
    return invalid("entry_values_invalid", "Extension entries require a template.");
  }
  if (entry.source?.kind === "system" && entry.source.extensionId !== entry.extensionId) {
    return invalid("entry_values_invalid", "Entry source contradicts its extension.");
  }
  if (entry.source?.kind === "campaign") {
    if (entry.templateId !== null || entry.snapshot === undefined)
      return invalid("entry_values_invalid", "Campaign entries require a data-only snapshot.");
    if (!slot.accepts.includes(entry.snapshot.kind))
      return invalid("kind_not_accepted", "Campaign template kind is not accepted by the slot.");
  } else if (
    entry.snapshot !== undefined ||
    (entry.source?.kind === "system" && entry.source.templateId !== entry.templateId) ||
    (entry.source?.kind === "personal" && entry.templateId !== null)
  ) {
    return invalid("entry_values_invalid", "Entry source contradicts its template reference.");
  }
  if (
    entry.templateId === null &&
    !(entry.source?.kind === "campaign" && entry.snapshot && "base" in entry.snapshot)
  ) {
    if (Object.hasOwn(entry.values, "actions") || Object.hasOwn(entry.values, "grantedActions")) {
      return invalid(
        "custom_entry_with_actions",
        "Custom entries are data-only and cannot carry granted actions.",
      );
    }
    const limits: Record<string, number> = { name: 200, description: 2000, notes: 2000 };
    for (const [key, value] of Object.entries(entry.values)) {
      if (!Object.hasOwn(limits, key) || typeof value !== "string" || value.length > limits[key]!) {
        return invalid(
          "entry_values_invalid",
          "Personal entries accept bounded name, description and notes only.",
          key,
        );
      }
    }
    if (typeof entry.values.name !== "string" || entry.values.name.trim().length === 0) {
      return invalid("entry_values_invalid", "Personal entry name is required.", "name");
    }
    return { ok: true };
  }
  const key = templateKey(entry);
  const template = templates.find((candidate) => candidate.id === key);
  if (template === undefined) {
    return invalid("entry_values_invalid", "Entry template is unknown.");
  }
  if (!slot.accepts.some((kind) => kind === template.kind)) {
    return invalid("kind_not_accepted", "Template kind is not accepted by the slot.", template.id);
  }
  const fields = new Map(template.fields.map((field) => [field.id, field]));
  for (const id of Object.keys(entry.values)) {
    const field = fields.get(id);
    if (field === undefined) {
      return invalid("entry_values_invalid", "Entry value is not a template field.", id);
    }
    if (!validEntryValue(field, entry.values[id])) {
      return invalid("entry_values_invalid", "Entry value violates its template field type.", id);
    }
  }
  return { ok: true };
}

export function validEntryValue(field: FieldV1, value: unknown): boolean {
  const type = fieldType(field);
  return type.entryValue && type.decode(field, value).ok;
}

function invalid(code: EntryValidationCode, message: string, definitionId?: string): EntryValidationResult {
  return {
    ok: false,
    code,
    message,
    ...(definitionId === undefined ? {} : { definitionId }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Metadata never supplies executable authority; callers verify provenance against the package. */
/**
 * Lookup key of the entry's template in an effective package (design 6.8):
 * the plain template ID for base templates, `<extensionId>:<templateId>` for
 * extension templates.
 */
export function templateKey(entry: CharacterEntryV1): string | null {
  const id = effectiveTemplateId(entry);
  return id === null || entry.extensionId === undefined ? id : `${entry.extensionId}:${id}`;
}

export function effectiveTemplateId(entry: CharacterEntryV1): string | null {
  return (
    entry.templateId ??
    (entry.source?.kind === "campaign" && entry.snapshot && "base" in entry.snapshot
      ? entry.snapshot.base.templateId
      : null)
  );
}
