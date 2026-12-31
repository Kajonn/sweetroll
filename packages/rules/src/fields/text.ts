import { type Static, Type } from "@sinclair/typebox";
import { DefinitionIdSchema } from "../package/schema/common.ts";
import { LabelSchema, TextSchema } from "../package/schema/text.ts";
import { INVALID, bindSelf, defineFieldType, valid } from "./field-type.ts";

export const TextFieldV1Schema = Type.Object(
  {
    kind: Type.Literal("text"),
    id: DefinitionIdSchema,
    label: LabelSchema,
    default: TextSchema,
    required: Type.Boolean(),
    minLength: Type.Number(),
    maxLength: Type.Number(),
  },
  { additionalProperties: false },
);
export type TextFieldV1 = Static<typeof TextFieldV1Schema>;

export const textField = defineFieldType({
  kind: "text",
  schema: TextFieldV1Schema,
  stored: true,
  entryValue: true,
  bindingTypes: (field) => ({ [field.id]: "text" }),
  bind: bindSelf,
  initialValue: (field) => field.default,
  decode(field, value) {
    if (typeof value !== "string") return INVALID;
    // An empty required value is incomplete, not invalid: the sheet asks for it.
    if (field.required && value.length === 0) return valid(value);
    return value.length >= field.minLength && value.length <= field.maxLength ? valid(value) : INVALID;
  },
  constraints: (field) => ({
    required: field.required,
    minLength: field.minLength,
    maxLength: field.maxLength,
  }),
  presetType: "string",
  fromPreset: (_field, value) => value,
});
