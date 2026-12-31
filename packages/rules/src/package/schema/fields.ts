import { type Static, type TObject, Type } from "@sinclair/typebox";
import { FIELD_TYPES } from "../../fields/registry.ts";

// Sheet field definitions. Each kind's schema lives with its behaviour in
// `src/fields/`; the field schema is the union of the registered kinds.

export { type BooleanFieldV1, BooleanFieldV1Schema } from "../../fields/boolean.ts";
export {
  type ChoiceOptionV1,
  ChoiceOptionV1Schema,
  type MultiChoiceFieldV1,
  MultiChoiceFieldV1Schema,
  type SingleChoiceFieldV1,
  SingleChoiceFieldV1Schema,
} from "../../fields/choice.ts";
export { type ComputedFieldV1, ComputedFieldV1Schema } from "../../fields/computed.ts";
export { type ImageFieldV1, ImageFieldV1Schema } from "../../fields/image.ts";
export {
  type DecimalFieldV1,
  DecimalFieldV1Schema,
  type IntegerFieldV1,
  IntegerFieldV1Schema,
} from "../../fields/number.ts";
export {
  type ResourceFieldV1,
  ResourceFieldV1Schema,
  type ResourceValueV1,
  ResourceValueV1Schema,
} from "../../fields/resource.ts";
export { type TextFieldV1, TextFieldV1Schema } from "../../fields/text.ts";

type Schemas<T extends readonly { schema: TObject }[]> = { -readonly [K in keyof T]: T[K]["schema"] };

export const FieldV1Schema = Type.Union(
  FIELD_TYPES.map((type) => type.schema) as Schemas<typeof FIELD_TYPES>,
);
export type FieldV1 = Static<typeof FieldV1Schema>;
