import {
  CharacterStateV1Schema,
  CharacterViewV1Schema,
  PushContextSchema,
  RollResultV1Schema,
} from "@sweetroll/rules/documents";
import { DefinitionIdSchema } from "@sweetroll/rules/schema";
import { type Static, Type } from "@sinclair/typebox";

import { entryChanges, newEntry, ResourceNumber, resourceAmounts } from "./character-edits.ts";
import { actionChoices, CharacterCommandResult, Decks, PushOptions, Roll } from "./character-rolls.ts";
import { FieldValue, literals, nullable, object, Revision, Uuid } from "./common.ts";
import { route } from "./route.ts";

// Playing a draft before anyone else can. The server keeps nothing of the
// sample character: whoever plays it holds it and sends it with each change.

/** A character on a draft, and the cards that are left in its decks. */
export const Sample = object({
  state: CharacterStateV1Schema,
  decks: Type.Record(
    DefinitionIdSchema,
    object({ shuffleId: Uuid, remaining: Type.Array(DefinitionIdSchema, { maxItems: 200 }) }),
    { maxProperties: 4, additionalProperties: false },
  ),
});
export type Sample = Static<typeof Sample>;

/** What can be done to a character on its sheet, as one value. */
export const SampleChange = Type.Union([
  object({
    kind: Type.Literal("setField"),
    fieldId: DefinitionIdSchema,
    value: FieldValue,
  }),
  object({
    kind: Type.Literal("bumpResource"),
    resourceId: DefinitionIdSchema,
    direction: literals("up", "down"),
  }),
  object({
    kind: Type.Literal("adjustResource"),
    resourceId: DefinitionIdSchema,
    delta: ResourceNumber,
  }),
  object({
    kind: Type.Literal("setResource"),
    resourceId: DefinitionIdSchema,
    ...resourceAmounts,
  }),
  object({ kind: Type.Literal("addEntry"), ...newEntry }),
  object({ kind: Type.Literal("updateEntry"), entryId: Uuid, ...entryChanges }),
  object({ kind: Type.Literal("removeEntry"), entryId: Uuid }),
  object({ kind: Type.Literal("act"), actionId: DefinitionIdSchema, ...actionChoices }),
  object({
    kind: Type.Literal("push"),
    parent: RollResultV1Schema,
    context: PushContextSchema,
  }),
]);
export type SampleChange = Static<typeof SampleChange>;

export const PlayedSample = object({
  /** The revision of the draft that this was played on. */
  revision: Revision,
  entityId: DefinitionIdSchema,
  sample: Sample,
  /** The sample is new: there was none, or the draft has changed so much that it no longer fits. */
  fresh: Type.Boolean(),
  view: CharacterViewV1Schema,
  decks: Decks,
  roll: nullable(Roll),
  nominal: CharacterCommandResult.properties.nominal,
  push: nullable(
    object({
      context: PushContextSchema,
      options: Type.Omit(PushOptions, ["revision"], { additionalProperties: false }),
    }),
  ),
});
export type PlayedSample = Static<typeof PlayedSample>;

const play = {
  method: "POST",
  access: "systems:write",
  body: object({
    entityId: Type.Optional({
      ...DefinitionIdSchema,
      description: "The kind of character; the first that players use when left out.",
    }),
    presetId: Type.Optional({ ...DefinitionIdSchema, description: "Start from a ready-made character." }),
    sample: Type.Optional(Sample),
    change: Type.Optional(SampleChange),
  }),
  example: {},
  success: { status: 200, schema: PlayedSample },
  bodyLimit: 1024 * 1024,
} as const;

export const sampleRoutes = {
  playSystemSample: route({
    id: "playSystemSample",
    path: "/systems/{systemId}/sample",
    description:
      "Play a sample character on the current draft: start one, or send the one from the last answer with a change. The server rolls and stores nothing.",
    params: object({ systemId: Uuid }),
    ...play,
  }),
  playExtensionSample: route({
    id: "playExtensionSample",
    path: "/extensions/{extensionId}/sample",
    description:
      "Play a sample character on the base version of an extension together with its current draft. The server rolls and stores nothing.",
    params: object({ extensionId: Uuid }),
    ...play,
  }),
} as const;
