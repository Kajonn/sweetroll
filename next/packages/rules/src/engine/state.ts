import type { RuntimeResult, RuntimeStateV1, RuntimeStoredValue } from "./runtime-types.ts";
import { fieldType } from "../fields/registry.ts";
import type { BindingValue } from "../language/evaluate.ts";
import type { CharacterEntryV1, EntityDefinitionV1, FieldV1 } from "../package/schema/index.ts";

export function initializeState(
  entity: EntityDefinitionV1,
  values: Record<string, unknown> = {},
): RuntimeResult<RuntimeStateV1> {
  if (!isRecord(values)) return invalidState("Initial values must be an object.");

  const fields = new Map(entity.fields.map((field) => [field.id, field]));
  for (const id of Object.keys(values)) {
    const field = fields.get(id);
    if (field === undefined || !fieldType(field).stored) {
      return invalidState("Initial values contain an unknown or computed field.", id);
    }
  }

  const stored: Record<string, RuntimeStoredValue> = {};
  for (const field of entity.fields) {
    if (!fieldType(field).stored) continue;
    const supplied = Object.hasOwn(values, field.id);
    const value = supplied ? values[field.id] : structuredClone(fieldType(field).initialValue(field));
    const decoded = decodeFieldValue(field, value, supplied);
    if (!decoded.ok) return decoded;
    stored[field.id] = decoded.value;
  }
  return { ok: true, value: { schemaVersion: "1.0", values: stored, entries: {} } };
}

export function decodeRuntimeState(
  entity: EntityDefinitionV1,
  input: unknown,
): RuntimeResult<RuntimeStateV1> {
  if (
    !isRecord(input) ||
    Object.keys(input).length !== 3 ||
    input.schemaVersion !== "1.0" ||
    !isRecord(input.values) ||
    !isRecord(input.entries)
  ) {
    return invalidState("State does not match runtime schema version 1.0.");
  }
  const entries: Record<string, CharacterEntryV1> = {};
  for (const [entryId, entry] of Object.entries(input.entries)) {
    if (!isEntryShape(entry)) return invalidState("State contains an invalid character entry.", entryId);
    entries[entryId] = entry;
  }

  const stateValues = input.values;
  const expected = entity.fields.filter((field) => fieldType(field).stored);
  const fields = new Map(entity.fields.map((field) => [field.id, field]));
  for (const id of Object.keys(stateValues)) {
    const field = fields.get(id);
    if (field === undefined || !fieldType(field).stored) {
      return invalidState("State contains an unknown or computed field.", id);
    }
  }
  if (expected.some((field) => !Object.hasOwn(stateValues, field.id))) {
    return invalidState("State is missing a stored field.");
  }

  const values: Record<string, RuntimeStoredValue> = {};
  for (const field of expected) {
    const decoded = decodeFieldValue(field, stateValues[field.id], false);
    if (!decoded.ok) return decoded;
    values[field.id] = decoded.value;
  }
  return { ok: true, value: { schemaVersion: "1.0", values, entries } };
}

export function buildFieldBindings(
  entity: EntityDefinitionV1,
  state: RuntimeStateV1,
): Record<string, BindingValue> {
  const bindings: Record<string, BindingValue> = {};
  for (const field of entity.fields)
    Object.assign(bindings, fieldType(field).bind(field, state.values[field.id]));
  return bindings;
}

function decodeFieldValue(
  field: FieldV1,
  value: unknown,
  initializing: boolean,
): RuntimeResult<RuntimeStoredValue> {
  const decoded = fieldType(field).decode(field, value);
  if (decoded.ok) return decoded;
  if (initializing && decoded.unsupported) {
    return {
      ok: false,
      error: {
        code: "unsupported_field_value",
        message: "Image field values are not supported.",
        definitionId: field.id,
      },
    };
  }
  return invalidField(field.id);
}

function invalidField(definitionId: string): RuntimeResult<never> {
  return invalidState("State contains an invalid field value.", definitionId);
}

function invalidState(message: string, definitionId?: string): RuntimeResult<never> {
  return {
    ok: false,
    error: { code: "invalid_state", message, ...(definitionId === undefined ? {} : { definitionId }) },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEntryShape(value: unknown): value is CharacterEntryV1 {
  return (
    isRecord(value) &&
    typeof value.entryId === "string" &&
    typeof value.slotId === "string" &&
    (typeof value.templateId === "string" || value.templateId === null) &&
    isRecord(value.values)
  );
}
