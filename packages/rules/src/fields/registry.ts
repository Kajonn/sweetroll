import type { FieldV1 } from "../package/schema/fields.ts";
import { booleanField } from "./boolean.ts";
import { multiChoiceField, singleChoiceField } from "./choice.ts";
import { computedField } from "./computed.ts";
import type { FieldBehaviour } from "./field-type.ts";
import { imageField } from "./image.ts";
import { decimalField, integerField } from "./number.ts";
import { resourceField } from "./resource.ts";
import { textField } from "./text.ts";

/** Every kind of sheet field. The field schema is the union of their schemas, in this order. */
export const FIELD_TYPES = [
  textField,
  integerField,
  decimalField,
  booleanField,
  singleChoiceField,
  multiChoiceField,
  resourceField,
  computedField,
  imageField,
] as const;

export type FieldKind = (typeof FIELD_TYPES)[number]["kind"];

const byKind: ReadonlyMap<string, unknown> = new Map(FIELD_TYPES.map((type) => [type.kind, type]));

/** The behaviour of a field's kind. */
export function fieldType<F extends FieldV1>(field: F): FieldBehaviour<F> {
  return byKind.get(field.kind) as FieldBehaviour<F>;
}
