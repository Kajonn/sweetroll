import { type Static, Type } from "@sinclair/typebox";

import { PACKAGE_LIMITS } from "../limits.ts";
import { DefinitionIdSchema, ValueTypeSchema } from "./common.ts";
import { PushPolicySchema } from "./push-policy.ts";
import { DocumentScalarValueSchema, LabelSchema, LONG_TEXT_MAX_LENGTH } from "./text.ts";

// Expressions, rolls, resource actions, decks and template-granted actions.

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

// Design 6.4. An outcome band names the result of a roll;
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
    // Design 6.4: the target may be a character of `entityId` or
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

// Design 6.4. Ordered resets and amounts over the entity's own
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

// Design 6.4. A deck is a dataset whose records are cards.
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

// Only template-granted actions may carry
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
