import { type Static, Type } from "@sinclair/typebox";
import { DefinitionIdSchema } from "../package/schema/common.ts";
import { LabelSchema } from "../package/schema/text.ts";
import { INVALID, bindSelf, defineFieldType, valid } from "./field-type.ts";

export const ChoiceOptionV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    label: LabelSchema,
  },
  { additionalProperties: false },
);
export type ChoiceOptionV1 = Static<typeof ChoiceOptionV1Schema>;

export const SingleChoiceFieldV1Schema = Type.Object(
  {
    kind: Type.Literal("singleChoice"),
    id: DefinitionIdSchema,
    label: LabelSchema,
    required: Type.Boolean(),
    default: Type.Union([DefinitionIdSchema, Type.Null()]),
    options: Type.Array(ChoiceOptionV1Schema),
    optionsFrom: Type.Optional(DefinitionIdSchema),
  },
  { additionalProperties: false },
);
export type SingleChoiceFieldV1 = Static<typeof SingleChoiceFieldV1Schema>;

export const MultiChoiceFieldV1Schema = Type.Object(
  {
    kind: Type.Literal("multiChoice"),
    id: DefinitionIdSchema,
    label: LabelSchema,
    required: Type.Boolean(),
    default: Type.Array(DefinitionIdSchema),
    options: Type.Array(ChoiceOptionV1Schema),
    optionsFrom: Type.Optional(DefinitionIdSchema),
  },
  { additionalProperties: false },
);
export type MultiChoiceFieldV1 = Static<typeof MultiChoiceFieldV1Schema>;

function choiceConstraints(field: { required: boolean; options: ChoiceOptionV1[] }) {
  return { required: field.required, options: field.options.map((option) => ({ ...option })) };
}

export const singleChoiceField = defineFieldType({
  kind: "singleChoice",
  schema: SingleChoiceFieldV1Schema,
  stored: true,
  entryValue: true,
  bindingTypes: (field) => ({ [field.id]: "text" }),
  bind: bindSelf,
  initialValue: (field) => field.default,
  decode(field, value) {
    if (value === null) return valid(null);
    return typeof value === "string" && field.options.some((option) => option.id === value)
      ? valid(value)
      : INVALID;
  },
  constraints: choiceConstraints,
  presetType: "string",
  fromPreset: (_field, value) => value,
});

export const multiChoiceField = defineFieldType({
  kind: "multiChoice",
  schema: MultiChoiceFieldV1Schema,
  stored: true,
  entryValue: true,
  bindingTypes: (field) => ({ [field.id]: "choiceSet" }),
  bind: bindSelf,
  initialValue: (field) => field.default,
  decode(field, value) {
    if (!Array.isArray(value) || value.some((id) => typeof id !== "string")) return INVALID;
    const ids = value as string[];
    const options = new Set(field.options.map((option) => option.id));
    return new Set(ids).size === ids.length && ids.every((id) => options.has(id)) ? valid([...ids]) : INVALID;
  },
  constraints: choiceConstraints,
  // A preset row holds one value per column, which cannot list several options.
  presetType: null,
  fromPreset: (_field, value) => value,
});
