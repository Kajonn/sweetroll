import { type Static, Type } from "@sinclair/typebox";
import { DefinitionIdSchema, ValueTypeSchema } from "../package/schema/common.ts";
import { LabelSchema } from "../package/schema/text.ts";
import { INVALID, defineFieldType } from "./field-type.ts";

export const ComputedFieldV1Schema = Type.Object(
  {
    kind: Type.Literal("computed"),
    id: DefinitionIdSchema,
    label: LabelSchema,
    valueType: ValueTypeSchema,
    expressionId: DefinitionIdSchema,
  },
  { additionalProperties: false },
);
export type ComputedFieldV1 = Static<typeof ComputedFieldV1Schema>;

/** The rules derive a computed value from its expression; nothing is stored. */
export const computedField = defineFieldType({
  kind: "computed",
  schema: ComputedFieldV1Schema,
  stored: false,
  entryValue: false,
  bindingTypes: (field) => ({ [field.id]: field.valueType }),
  bind: () => ({}),
  initialValue: () => undefined,
  decode: () => INVALID,
  constraints: () => ({}),
  presetType: null,
  fromPreset: (_field, value) => value,
});
