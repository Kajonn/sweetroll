import { type Static, Type } from "@sinclair/typebox";
import { DefinitionIdSchema } from "../package/schema/common.ts";
import { LabelSchema } from "../package/schema/text.ts";
import { defineFieldType, valid } from "./field-type.ts";

export const ImageFieldV1Schema = Type.Object(
  {
    kind: Type.Literal("image"),
    id: DefinitionIdSchema,
    label: LabelSchema,
    required: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type ImageFieldV1 = Static<typeof ImageFieldV1Schema>;

/**
 * An image field places a picture on the sheet. Characters store null for it;
 * expressions cannot read it.
 */
export const imageField = defineFieldType({
  kind: "image",
  schema: ImageFieldV1Schema,
  stored: true,
  entryValue: false,
  bindingTypes: () => ({}),
  bind: () => ({}),
  initialValue: () => null,
  decode: (_field, value) => (value === null ? valid(null) : { ok: false, unsupported: true }),
  constraints: (field) => ({ required: field.required }),
  presetType: null,
  fromPreset: (_field, value) => value,
});
