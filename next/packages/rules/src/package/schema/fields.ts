import { type Static, Type } from "@sinclair/typebox";

import { DefinitionIdSchema, ValueTypeSchema } from "./common.ts";
import { LabelSchema, TextSchema } from "./text.ts";

// Sheet field definitions.

export const ChoiceOptionV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    label: LabelSchema,
  },
  { additionalProperties: false },
);
export type ChoiceOptionV1 = Static<typeof ChoiceOptionV1Schema>;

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

export const IntegerFieldV1Schema = Type.Object(
  {
    kind: Type.Literal("integer"),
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
export type IntegerFieldV1 = Static<typeof IntegerFieldV1Schema>;

export const DecimalFieldV1Schema = Type.Object(
  {
    kind: Type.Literal("decimal"),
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
export type DecimalFieldV1 = Static<typeof DecimalFieldV1Schema>;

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

export const FieldV1Schema = Type.Union([
  TextFieldV1Schema,
  IntegerFieldV1Schema,
  DecimalFieldV1Schema,
  BooleanFieldV1Schema,
  SingleChoiceFieldV1Schema,
  MultiChoiceFieldV1Schema,
  ResourceFieldV1Schema,
  ComputedFieldV1Schema,
  ImageFieldV1Schema,
]);
export type FieldV1 = Static<typeof FieldV1Schema>;
