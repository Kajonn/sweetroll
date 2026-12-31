import { type Static, Type } from "@sinclair/typebox";
import {
  BindingValueSchema,
  DieResultSchema,
  PushResultSchema,
  RollBreakdownSchema,
} from "../language/result.ts";
import { DefinitionIdSchema } from "../package/schema/common.ts";

const Id = Type.String({ minLength: 1 });

/** A value the roll read, and where it came from. */
export const RollBindingV1Schema = Type.Object(
  {
    scope: Type.Union([
      Type.Literal("fields"),
      Type.Literal("inputs"),
      Type.Literal("item"),
      Type.Literal("aggregates"),
      Type.Literal("target"),
      Type.Literal("opposed"),
    ]),
    definitionId: Type.String({ minLength: 1, maxLength: 205 }),
    value: BindingValueSchema,
  },
  { additionalProperties: false },
);
export type RollBindingV1 = Static<typeof RollBindingV1Schema>;

/**
 * Who may see a roll. The rules stamp every new roll `owner_only`; the server
 * sets the campaign audience after resolution.
 */
export const RollAudienceV1Schema = Type.Union([
  Type.Literal("owner_only"),
  Type.Literal("gm_only"),
  Type.Literal("campaign"),
]);
export type RollAudienceV1 = Static<typeof RollAudienceV1Schema>;

/** Design 6.4: the first outcome band whose condition holds. */
export const RollOutcomeResultSchema = Type.Object(
  { id: DefinitionIdSchema, label: Type.String() },
  { additionalProperties: false },
);
export type RollOutcome = Static<typeof RollOutcomeResultSchema>;

/** Design 6.4: a named number shown with the result, such as a margin. */
export const RollDetailResultSchema = Type.Object(
  { id: DefinitionIdSchema, label: Type.String(), value: Type.Number() },
  { additionalProperties: false },
);
export type RollDetail = Static<typeof RollDetailResultSchema>;

/**
 * Design 6.4: the result of a roll action, a push or a deck draw. Rolls never
 * change the character; this document is all a roll leaves behind. The dice
 * breakdown and the push record inside it carry their own `version`.
 */
export const RollResultV1Schema = Type.Object(
  {
    schemaVersion: Type.Literal("1.0"),
    /** The campaign character a targeted roll was made against. */
    targetCharacterId: Type.Optional(Id),
    /** The roll an opposed roll answers. */
    respondsTo: Type.Optional(Id),
    push: Type.Optional(PushResultSchema),
    breakdown: RollBreakdownSchema,
    actionId: DefinitionIdSchema,
    expression: Type.String(),
    dice: Type.Array(DieResultSchema),
    bindings: Type.Array(RollBindingV1Schema),
    total: Type.Number(),
    outcome: Type.Optional(RollOutcomeResultSchema),
    details: Type.Optional(Type.Array(RollDetailResultSchema, { maxItems: 8 })),
    output: Type.String(),
    audience: RollAudienceV1Schema,
  },
  { additionalProperties: false },
);
export type RollResultV1 = Static<typeof RollResultV1Schema>;
