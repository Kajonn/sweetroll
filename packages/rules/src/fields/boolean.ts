import { type Static, Type } from "@sinclair/typebox";
import { DefinitionIdSchema } from "../package/schema/common.ts";
import { LabelSchema } from "../package/schema/text.ts";
import { INVALID, bindSelf, defineFieldType, valid } from "./field-type.ts";

export const BooleanFieldV1Schema = Type.Object(
  {
    kind: Type.Literal("boolean"),
    id: DefinitionIdSchema,
    label: LabelSchema,
    default: Type.Boolean(),
    required: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type BooleanFieldV1 = Static<typeof BooleanFieldV1Schema>;

export const booleanField = defineFieldType({
  kind: "boolean",
  schema: BooleanFieldV1Schema,
  stored: true,
  entryValue: true,
  bindingTypes: (field) => ({ [field.id]: "boolean" }),
  bind: bindSelf,
  initialValue: (field) => field.default,
  decode: (_field, value) => (typeof value === "boolean" ? valid(value) : INVALID),
  constraints: (field) => ({ required: field.required }),
  presetType: "boolean",
  fromPreset: (_field, value) => value,
});
