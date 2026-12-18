import { type Static, Type } from "@sinclair/typebox";

import { PACKAGE_LIMITS } from "../limits.ts";
import { DefinitionIdSchema, ValueTypeSchema } from "./common.ts";
import { CustomDieSchema } from "./dice.ts";
import { ImageDescriptorSchema } from "./image.ts";
import { DocumentScalarValueSchema, LabelSchema, LONG_TEXT_MAX_LENGTH, TextSchema } from "./text.ts";
import { ActionV1Schema, DeckV1Schema, GrantedActionV1Schema, SourceExpressionV1Schema } from "./actions.ts";
import { FieldV1Schema } from "./fields.ts";
import { SheetV1Schema } from "./sheet.ts";

export * from "./actions.ts";
export * from "./fields.ts";
export * from "./sheet.ts";

export const EntityDefinitionV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    label: LabelSchema,
    kind: Type.Optional(Type.Union([Type.Literal("playable"), Type.Literal("npc")])),
    // Design 6.1: rows of this dataset are ready-made characters.
    // Creating from a row copies its values; the character is not linked to it.
    presetsFrom: Type.Optional(DefinitionIdSchema),
    fields: Type.Array(FieldV1Schema, { maxItems: PACKAGE_LIMITS.fields }),
  },
  { additionalProperties: false },
);
export type EntityDefinitionV1 = Static<typeof EntityDefinitionV1Schema>;

export const ReferenceRecordV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    label: LabelSchema,
    values: Type.Record(DefinitionIdSchema, DocumentScalarValueSchema, {
      additionalProperties: false,
      maxProperties: PACKAGE_LIMITS.referenceRecordValues,
    }),
  },
  { additionalProperties: false },
);
export type ReferenceRecordV1 = Static<typeof ReferenceRecordV1Schema>;

export const ReferenceDataV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    label: LabelSchema,
    keyColumn: Type.Optional(DefinitionIdSchema),
    columns: Type.Optional(
      Type.Record(DefinitionIdSchema, ValueTypeSchema, {
        additionalProperties: false,
        maxProperties: PACKAGE_LIMITS.referenceRecordValues,
      }),
    ),
    records: Type.Array(ReferenceRecordV1Schema, {
      maxItems: PACKAGE_LIMITS.referenceRecordsPerSet,
    }),
  },
  { additionalProperties: false },
);
export type ReferenceDataV1 = Static<typeof ReferenceDataV1Schema>;

// Templates and slots live here, next to the field and action schemas they
// embed, so the schema import graph stays acyclic: dynamic.ts re-exports them,
// and a dynamic.ts <-> document.ts cycle fails under native Node ESM.
export const TemplateKindSchema = Type.Union([
  Type.Literal("item"),
  Type.Literal("spell"),
  Type.Literal("talent"),
  Type.Literal("effect"),
]);
export type TemplateKind = Static<typeof TemplateKindSchema>;

export const ObjectTemplateV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    image: Type.Optional(ImageDescriptorSchema),
    label: LabelSchema,
    kind: TemplateKindSchema,
    // Numeric fields whose value is per unit: sums over a slot multiply them by
    // the entry's quantity (weight, cost). Other fields count once per entry.
    quantityFields: Type.Optional(Type.Array(DefinitionIdSchema, { maxItems: 64, uniqueItems: true })),
    description: Type.Optional(Type.String({ maxLength: LONG_TEXT_MAX_LENGTH })),
    fields: Type.Array(FieldV1Schema, { maxItems: 64 }),
    grantedActions: Type.Array(GrantedActionV1Schema, { maxItems: 16 }),
  },
  { additionalProperties: false },
);
export type ObjectTemplateV1 = Static<typeof ObjectTemplateV1Schema>;

export const SlotDefinitionV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    label: LabelSchema,
    accepts: Type.Array(TemplateKindSchema, { minItems: 1, maxItems: 4 }),
    maxEntries: Type.Optional(Type.Integer({ minimum: 1, maximum: 200 })),
  },
  { additionalProperties: false },
);
export type SlotDefinitionV1 = Static<typeof SlotDefinitionV1Schema>;

export const ValidationV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    expressionId: DefinitionIdSchema,
    severity: Type.Union([Type.Literal("error"), Type.Literal("warning")]),
    message: Type.String({ maxLength: LONG_TEXT_MAX_LENGTH }),
    targetId: DefinitionIdSchema,
    targetEntityId: Type.Optional(DefinitionIdSchema),
  },
  { additionalProperties: false },
);
export type ValidationV1 = Static<typeof ValidationV1Schema>;

export const SystemPresentationSchema = Type.Object(
  {
    componentStyle: Type.Optional(Type.Union([Type.Literal("default"), Type.Literal("classic")])),
    colorPreset: Type.Union([Type.Literal("default"), Type.Literal("blue"), Type.Literal("ochre")]),
  },
  { additionalProperties: false },
);
export type SystemPresentation = Static<typeof SystemPresentationSchema>;

export const SystemMetadataV1Schema = Type.Object(
  {
    name: LabelSchema,
    description: Type.String({ maxLength: LONG_TEXT_MAX_LENGTH }),
    language: TextSchema,
    defaultDice: TextSchema,
    presentation: Type.Optional(SystemPresentationSchema),
  },
  { additionalProperties: false },
);
export type SystemMetadataV1 = Static<typeof SystemMetadataV1Schema>;

export const SystemDocumentV1Schema = Type.Object(
  {
    schemaVersion: Type.Literal("2.0"),
    metadata: SystemMetadataV1Schema,
    entities: Type.Array(EntityDefinitionV1Schema, { maxItems: PACKAGE_LIMITS.entities }),
    dice: Type.Optional(Type.Array(CustomDieSchema, { maxItems: PACKAGE_LIMITS.customDice })),
    decks: Type.Optional(Type.Array(DeckV1Schema, { maxItems: PACKAGE_LIMITS.decks })),
    referenceData: Type.Array(ReferenceDataV1Schema, {
      maxItems: PACKAGE_LIMITS.referenceDataSets,
    }),
    sheets: Type.Array(SheetV1Schema, { maxItems: PACKAGE_LIMITS.sheets }),
    expressions: Type.Array(SourceExpressionV1Schema, {
      maxItems: PACKAGE_LIMITS.expressions,
    }),
    actions: Type.Array(ActionV1Schema, { maxItems: PACKAGE_LIMITS.actions }),
    validations: Type.Array(ValidationV1Schema, {
      maxItems: PACKAGE_LIMITS.validations,
    }),
    templates: Type.Array(ObjectTemplateV1Schema, { maxItems: 128 }),
    slots: Type.Array(SlotDefinitionV1Schema, { maxItems: 64 }),
  },
  { additionalProperties: false },
);
export type SystemDocumentV1 = Static<typeof SystemDocumentV1Schema>;
