import { ImageDescriptorSchema } from "./image.ts";
import { Type, type Static } from "@sinclair/typebox";

import { PushPolicySchema } from "./push-policy.ts";

import { CustomDieSchema } from "./dice.ts";
import { PACKAGE_LIMITS } from "../limits.ts";
import { DefinitionIdSchema, ValueTypeSchema } from "./common.ts";

const LABEL_MAX_LENGTH = 120;
const LONG_TEXT_MAX_LENGTH = 2_000;
const TEXT_MAX_LENGTH = 10_000;

const LabelSchema = Type.String({ maxLength: LABEL_MAX_LENGTH });
const TextSchema = Type.String({ maxLength: TEXT_MAX_LENGTH });
const DocumentScalarValueSchema = Type.Union([TextSchema, Type.Number(), Type.Boolean(), Type.Null()]);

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

export const EntityDefinitionV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    label: LabelSchema,
    kind: Type.Optional(Type.Union([Type.Literal("playable"), Type.Literal("npc")])),
    // Design 6.1 (SRD gaps S3): rows of this dataset are ready-made characters.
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

export const HeadingSheetElementV1Schema = Type.Object(
  {
    kind: Type.Literal("heading"),
    id: DefinitionIdSchema,
    visibleWhen: Type.Optional(DefinitionIdSchema),
    text: TextSchema,
    level: Type.Union([Type.Literal(2), Type.Literal(3)]),
  },
  { additionalProperties: false },
);
export type HeadingSheetElementV1 = Static<typeof HeadingSheetElementV1Schema>;

export const FieldSheetElementV1Schema = Type.Object(
  {
    kind: Type.Literal("field"),
    id: DefinitionIdSchema,
    visibleWhen: Type.Optional(DefinitionIdSchema),
    fieldId: DefinitionIdSchema,
  },
  { additionalProperties: false },
);
export type FieldSheetElementV1 = Static<typeof FieldSheetElementV1Schema>;

export const ResourceSheetElementV1Schema = Type.Object(
  {
    kind: Type.Literal("resource"),
    id: DefinitionIdSchema,
    visibleWhen: Type.Optional(DefinitionIdSchema),
    resourceId: DefinitionIdSchema,
  },
  { additionalProperties: false },
);
export type ResourceSheetElementV1 = Static<typeof ResourceSheetElementV1Schema>;

export const ActionSheetElementV1Schema = Type.Object(
  {
    kind: Type.Literal("action"),
    id: DefinitionIdSchema,
    visibleWhen: Type.Optional(DefinitionIdSchema),
    actionId: DefinitionIdSchema,
  },
  { additionalProperties: false },
);
export type ActionSheetElementV1 = Static<typeof ActionSheetElementV1Schema>;

// Slot placement element (Task 5 schema half; Task 6 owns the creator UI).
// Binds a sheet position to a slot definition from `slots`; the runtime
// projects the slot's entries (and their granted actions) at this position.
// Additive union member: sheets without slot elements validate exactly as
// before, and documents/packages carrying them now survive strict decode.
export const SlotSheetElementV1Schema = Type.Object(
  {
    kind: Type.Literal("slot"),
    id: DefinitionIdSchema,
    visibleWhen: Type.Optional(DefinitionIdSchema),
    slotId: DefinitionIdSchema,
  },
  { additionalProperties: false },
);
export type SlotSheetElementV1 = Static<typeof SlotSheetElementV1Schema>;

export const SheetElementV1Schema = Type.Union([
  HeadingSheetElementV1Schema,
  FieldSheetElementV1Schema,
  ResourceSheetElementV1Schema,
  ActionSheetElementV1Schema,
  SlotSheetElementV1Schema,
]);
export type SheetElementV1 = Static<typeof SheetElementV1Schema>;

export const SheetSectionV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    label: LabelSchema,
    // Design 6.3 (SRD gaps S9): shown only while this boolean field of the sheet's entity is true.
    visibleWhen: Type.Optional(DefinitionIdSchema),
    elements: Type.Array(SheetElementV1Schema, { maxItems: PACKAGE_LIMITS.sheetElements }),
  },
  { additionalProperties: false },
);
export type SheetSectionV1 = Static<typeof SheetSectionV1Schema>;

export const SheetV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    label: LabelSchema,
    targetEntityId: DefinitionIdSchema,
    sections: Type.Array(SheetSectionV1Schema, {
      maxItems: PACKAGE_LIMITS.sectionsPerSheet,
    }),
  },
  { additionalProperties: false },
);
export type SheetV1 = Static<typeof SheetV1Schema>;

export const SourceExpressionV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    context: Type.Union([
      Type.Literal("computed"),
      Type.Literal("roll"),
      Type.Literal("validation"),
      // Evaluated after a roll: an outcome band's condition or a detail value.
      Type.Literal("outcome"),
    ]),
    resultType: ValueTypeSchema,
    source: Type.String({ maxLength: PACKAGE_LIMITS.expressionBytes }),
    fallback: DocumentScalarValueSchema,
  },
  { additionalProperties: false },
);
export type SourceExpressionV1 = Static<typeof SourceExpressionV1Schema>;

export const ActionInputV1Schema = Type.Object(
  {
    id: DefinitionIdSchema,
    label: LabelSchema,
    valueType: Type.Union([
      Type.Literal("integer"),
      Type.Literal("decimal"),
      Type.Literal("boolean"),
      Type.Literal("text"),
    ]),
    required: Type.Boolean(),
    default: DocumentScalarValueSchema,
  },
  { additionalProperties: false },
);
export type ActionInputV1 = Static<typeof ActionInputV1Schema>;

// Design 6.4 (rules coverage R5). An outcome band names the result of a roll;
// the first band whose condition is true applies. A detail is a named number
// shown with the result, such as a margin. Both are `outcome` expressions that
// may read `roll.total`, the roller's fields and inputs, and rolled("group").
export const RollOutcomeV1Schema = Type.Object(
  { id: DefinitionIdSchema, label: LabelSchema, expressionId: DefinitionIdSchema },
  { additionalProperties: false },
);
export type RollOutcomeV1 = Static<typeof RollOutcomeV1Schema>;

export const RollActionV1Schema = Type.Object(
  {
    // Design 6.4 (SRD gaps S7): the target may be a character of `entityId` or
    // of any `otherEntityIds`; formulas read the fields all of them define.
    // `optional` lets the action run without a target: the roll may not read
    // `target.`, and outcomes and details that read it are skipped.
    target: Type.Optional(
      Type.Object(
        {
          entityId: DefinitionIdSchema,
          otherEntityIds: Type.Optional(
            Type.Array(DefinitionIdSchema, { minItems: 1, maxItems: 8, uniqueItems: true }),
          ),
          optional: Type.Optional(Type.Literal(true)),
        },
        { additionalProperties: false },
      ),
    ),
    respondsTo: Type.Optional(Type.Literal(true)),
    outcomes: Type.Optional(Type.Array(RollOutcomeV1Schema, { maxItems: 16 })),
    details: Type.Optional(Type.Array(RollOutcomeV1Schema, { maxItems: 8 })),
    pushPolicy: Type.Optional(PushPolicySchema),
    kind: Type.Literal("roll"),
    id: DefinitionIdSchema,
    label: LabelSchema,
    expressionId: DefinitionIdSchema,
    inputs: Type.Array(ActionInputV1Schema),
    outputTemplate: Type.String({ maxLength: LONG_TEXT_MAX_LENGTH }),
  },
  { additionalProperties: false },
);
export type RollActionV1 = Static<typeof RollActionV1Schema>;

export const ResourceDeltaOperationV1Schema = Type.Object(
  {
    kind: Type.Literal("delta"),
    amount: Type.Number(),
  },
  { additionalProperties: false },
);
export type ResourceDeltaOperationV1 = Static<typeof ResourceDeltaOperationV1Schema>;

export const ResourceResetOperationV1Schema = Type.Object(
  { kind: Type.Literal("reset") },
  { additionalProperties: false },
);
export type ResourceResetOperationV1 = Static<typeof ResourceResetOperationV1Schema>;

export const ResourceBumpActionV1Schema = Type.Object(
  {
    kind: Type.Literal("resourceBump"),
    id: DefinitionIdSchema,
    label: LabelSchema,
    resourceId: DefinitionIdSchema,
    operation: Type.Union([ResourceDeltaOperationV1Schema, ResourceResetOperationV1Schema]),
  },
  { additionalProperties: false },
);
export type ResourceBumpActionV1 = Static<typeof ResourceBumpActionV1Schema>;

// Design 6.4 (SRD gaps S5). Ordered resets and amounts over the entity's own
// resources, applied in one command (a long rest). Amounts are clamped to the
// resource's bounds; the batch as a whole is one revision.
export const ResourceBatchActionV1Schema = Type.Object(
  {
    kind: Type.Literal("resourceBatch"),
    id: DefinitionIdSchema,
    label: LabelSchema,
    steps: Type.Array(
      Type.Object(
        {
          resourceId: DefinitionIdSchema,
          operation: Type.Union([ResourceDeltaOperationV1Schema, ResourceResetOperationV1Schema]),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 32 },
    ),
  },
  { additionalProperties: false },
);
export type ResourceBatchActionV1 = Static<typeof ResourceBatchActionV1Schema>;

// Design 6.4 (rules coverage R8). A deck is a dataset whose records are cards.
// Its only stored state is the remaining order, shared by a campaign or owned
// by a standalone character.
export const DeckV1Schema = Type.Object(
  { id: DefinitionIdSchema, label: LabelSchema, datasetId: DefinitionIdSchema },
  { additionalProperties: false },
);
export type DeckV1 = Static<typeof DeckV1Schema>;

export const DrawActionV1Schema = Type.Object(
  {
    kind: Type.Literal("draw"),
    id: DefinitionIdSchema,
    label: LabelSchema,
    deckId: DefinitionIdSchema,
    count: Type.Integer({ minimum: 1, maximum: PACKAGE_LIMITS.cardsPerDraw }),
  },
  { additionalProperties: false },
);
export type DrawActionV1 = Static<typeof DrawActionV1Schema>;

export const ShuffleActionV1Schema = Type.Object(
  {
    kind: Type.Literal("shuffle"),
    id: DefinitionIdSchema,
    label: LabelSchema,
    deckId: DefinitionIdSchema,
  },
  { additionalProperties: false },
);
export type ShuffleActionV1 = Static<typeof ShuffleActionV1Schema>;

export const ActionV1Schema = Type.Union([
  RollActionV1Schema,
  ResourceBumpActionV1Schema,
  ResourceBatchActionV1Schema,
  DrawActionV1Schema,
  ShuffleActionV1Schema,
]);
export type ActionV1 = Static<typeof ActionV1Schema>;

// Dynamic sheet objects (templates, slots). Defined here — next to the field
// and action schemas they embed — to keep the schema import graph acyclic
// (dynamic.ts re-exports these as the canonical path; see Task 1 report).
// A direct dynamic.ts <-> document.ts runtime import cycle throws
// "Cannot access before initialization" under native Node ESM.
//
// Nominal-action ruling (Task 5): only template-granted actions may carry
// `nominal`. Entity actions keep the exact ActionV1 shape above. A nominal
// granted action records activity and returns its display text without
// mechanical resolution or state changes; the runtime checks `nominal ===
// true`. The flag is an optional boolean (absent = non-nominal) so creator
// payloads that omit it validate exactly as before.
export const GrantedRollActionV1Schema = Type.Object(
  {
    ...RollActionV1Schema.properties,
    nominal: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type GrantedRollActionV1 = Static<typeof GrantedRollActionV1Schema>;

export const GrantedResourceBumpActionV1Schema = Type.Object(
  {
    ...ResourceBumpActionV1Schema.properties,
    nominal: Type.Optional(Type.Boolean()),
  },
  { additionalProperties: false },
);
export type GrantedResourceBumpActionV1 = Static<typeof GrantedResourceBumpActionV1Schema>;

export const GrantedActionV1Schema = Type.Union([
  GrantedRollActionV1Schema,
  GrantedResourceBumpActionV1Schema,
]);
export type GrantedActionV1 = Static<typeof GrantedActionV1Schema>;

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
