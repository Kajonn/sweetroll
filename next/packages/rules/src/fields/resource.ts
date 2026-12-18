import { type Static, Type } from "@sinclair/typebox";
import { DefinitionIdSchema } from "../package/schema/common.ts";
import { LabelSchema } from "../package/schema/text.ts";
import { INVALID, defineFieldType, isRecord, onStep, valid } from "./field-type.ts";

export const ResourceValueV1Schema = Type.Object(
  {
    current: Type.Number(),
    max: Type.Number(),
  },
  { additionalProperties: false },
);
export type ResourceValueV1 = Static<typeof ResourceValueV1Schema>;

export const ResourceFieldV1Schema = Type.Object(
  {
    kind: Type.Literal("resource"),
    id: DefinitionIdSchema,
    label: LabelSchema,
    default: ResourceValueV1Schema,
    min: Type.Number(),
    max: Type.Number(),
    step: Type.Number(),
    maxExpressionId: Type.Optional(DefinitionIdSchema),
    resetTo: Type.Union([Type.Literal("min"), Type.Literal("max")]),
    // Design 6.3: a new character starts at the maximum, and a calculated
    // maximum that rises from 0 fills the resource. Later changes stay manual.
    startFull: Type.Optional(Type.Literal(true)),
  },
  { additionalProperties: false },
);
export type ResourceFieldV1 = Static<typeof ResourceFieldV1Schema>;

export function isResourceValue(value: unknown): value is ResourceValueV1 {
  return (
    isRecord(value) &&
    typeof value.current === "number" &&
    typeof value.max === "number" &&
    Number.isFinite(value.current) &&
    Number.isFinite(value.max)
  );
}

/**
 * A resource reads as its current value, and as `<id>.current` and
 * `<id>.max`.
 */
export const resourceField = defineFieldType({
  kind: "resource",
  schema: ResourceFieldV1Schema,
  stored: true,
  entryValue: true,
  bindingTypes: (field) => ({
    [field.id]: "number",
    [`${field.id}.current`]: "number",
    [`${field.id}.max`]: "number",
  }),
  bind(field, value) {
    if (!isResourceValue(value)) return { [field.id]: value as never };
    return {
      [field.id]: value.current,
      [`${field.id}.current`]: value.current,
      [`${field.id}.max`]: value.max,
    };
  },
  initialValue: (field) =>
    field.startFull === true ? { current: field.default.max, max: field.default.max } : field.default,
  decode(field, value) {
    if (!isRecord(value) || Object.keys(value).length !== 2) return INVALID;
    const { current, max } = value;
    if (
      typeof current !== "number" ||
      typeof max !== "number" ||
      !Number.isFinite(current) ||
      !Number.isFinite(max) ||
      max < field.min ||
      max > field.max ||
      current < field.min ||
      current > max ||
      !onStep(current, field.min, field.step) ||
      !onStep(max, field.min, field.step)
    )
      return INVALID;
    return valid({ current, max });
  },
  constraints: (field) => ({ min: field.min, max: field.max, step: field.step }),
  // A preset's number fills both the current value and the maximum.
  presetType: "number",
  fromPreset: (_field, value) => ({ current: value, max: value }),
});
