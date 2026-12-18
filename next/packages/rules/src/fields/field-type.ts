import type { Static, TObject } from "@sinclair/typebox";
import type { CharacterProjectionFieldConstraints, RuntimeStoredValue } from "../engine/runtime-types.ts";
import type { BindingValue } from "../language/evaluate.ts";
import type { FieldBindingType } from "../language/typecheck.ts";

/** A stored value that passed its field's checks, or why it did not. */
export type DecodedFieldValue =
  | { ok: true; value: RuntimeStoredValue }
  | {
      ok: false;
      /** The kind stores no values of this shape at all, rather than an out-of-range one. */
      unsupported?: true;
    };

/** What the rules do with the fields of one kind. */
export type FieldBehaviour<F> = {
  /** False when the rules derive the value; characters store nothing for it. */
  stored: boolean;
  /** Whether template entries store a value of this kind. */
  entryValue: boolean;
  /** The expression bindings the field provides, by binding key. */
  bindingTypes(field: F): Record<string, FieldBindingType>;
  /** The binding values of a stored value. */
  bind(field: F, value: unknown): Record<string, BindingValue>;
  /** The value a new character starts with when none is supplied. */
  initialValue(field: F): unknown;
  /** Checks a stored value and returns a copy of it. */
  decode(field: F, value: unknown): DecodedFieldValue;
  /** What a sheet shows about the values it accepts. */
  constraints(field: F): CharacterProjectionFieldConstraints;
  /** The JSON type a preset row gives the field; null when presets cannot set it. */
  presetType: "string" | "number" | "boolean" | null;
  /** The initial value a preset row's value gives. */
  fromPreset(field: F, value: string | number | boolean): unknown;
};

/**
 * One kind of sheet field: its definition schema and its behaviour. A kind is
 * added by writing one of these in its own module and listing it in
 * `registry.ts`.
 */
export type FieldType<K extends string, S extends TObject> = {
  kind: K;
  /** The field's definition in a system document. */
  schema: S;
} & FieldBehaviour<Static<S>>;

export function defineFieldType<K extends string, S extends TObject>(type: FieldType<K, S>): FieldType<K, S> {
  return type;
}

export const INVALID: DecodedFieldValue = { ok: false };

export function valid(value: RuntimeStoredValue): DecodedFieldValue {
  return { ok: true, value };
}

/** The binding of a field read by its own ID. */
export function bindSelf(field: { id: string }, value: unknown): Record<string, BindingValue> {
  return { [field.id]: value as BindingValue };
}

export function onStep(value: number, min: number, step: number): boolean {
  if (!Number.isFinite(step) || step <= 0) return false;
  const quotient = (value - min) / step;
  return Math.abs(quotient - Math.round(quotient)) < 1e-9;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
