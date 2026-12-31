import { type Static, Type } from "@sinclair/typebox";
import { DefinitionIdSchema } from "../package/schema/common.ts";
import { LabelSchema } from "../package/schema/text.ts";
import { INVALID, bindSelf, defineFieldType, valid } from "./field-type.ts";
import { onStep } from "./resource-steps.ts";

function numberSchema<K extends "integer" | "decimal">(kind: K) {
  return Type.Object(
    {
      kind: Type.Literal(kind),
      id: DefinitionIdSchema,
      label: LabelSchema,
      default: Type.Number(),
      required: Type.Boolean(),
      min: Type.Number(),
      max: Type.Number(),
      step: Type.Number(),
    },
    { additionalProperties: false },
  );
}

export const IntegerFieldV1Schema = numberSchema("integer");
export type IntegerFieldV1 = Static<typeof IntegerFieldV1Schema>;
export const DecimalFieldV1Schema = numberSchema("decimal");
export type DecimalFieldV1 = Static<typeof DecimalFieldV1Schema>;

function inRange(field: { min: number; max: number; step: number }, value: number): boolean {
  return (
    Number.isFinite(value) && value >= field.min && value <= field.max && onStep(value, field.min, field.step)
  );
}

function numberField<K extends "integer" | "decimal">(
  kind: K,
  schema: ReturnType<typeof numberSchema<K>>,
  isNumber: (value: unknown) => value is number,
) {
  return defineFieldType({
    kind,
    schema,
    stored: true,
    entryValue: true,
    bindingTypes: (field) => ({ [field.id]: "number" }),
    bind: bindSelf,
    initialValue: (field) => field.default,
    decode: (field, value) => (isNumber(value) && inRange(field, value) ? valid(value) : INVALID),
    constraints: (field) => ({ required: field.required, min: field.min, max: field.max, step: field.step }),
    presetType: "number",
    fromPreset: (_field, value) => value,
  });
}

export const integerField = numberField("integer", IntegerFieldV1Schema, (value): value is number =>
  Number.isInteger(value),
);
export const decimalField = numberField(
  "decimal",
  DecimalFieldV1Schema,
  (value): value is number => typeof value === "number",
);
