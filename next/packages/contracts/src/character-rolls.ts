import { CharacterViewV1Schema, RollAudienceV1Schema, RollResultV1Schema } from "@sweetroll/rules/documents";
import { DefinitionIdSchema } from "@sweetroll/rules/schema";
import { type Static, Type } from "@sinclair/typebox";

import { PortraitState } from "./character-images.ts";
import { CharacterSheet, characterParams, shownRights } from "./characters.ts";
import {
  Cursor,
  DateTime,
  ImageRevision,
  ImageState,
  nullable,
  object,
  pageQuery,
  Revision,
  revisionCommand,
  Scalar,
  Text,
  Uuid,
} from "./common.ts";
import { route } from "./route.ts";

// Playing a character: actions and rolls, decks, activity, and one read for
// everything the sheet shows.

export const Roll = object({
  rollId: Uuid,
  ...RollResultV1Schema.properties,
  targetCharacterId: Type.Optional(Uuid),
  respondsTo: Type.Optional(Uuid),
});
export type Roll = Static<typeof Roll>;

export const CharacterCommandResult = object({
  characterId: Uuid,
  revision: Revision,
  roll: nullable(Roll),
  nominal: Type.Union([object({ actionId: DefinitionIdSchema, entryId: Text, output: Text }), Type.Null()], {
    description: "What an action that rolls nothing says.",
  }),
});
export type CharacterCommandResult = Static<typeof CharacterCommandResult>;

export const RollOptions = object({
  targets: Type.Array(object({ characterId: Uuid, name: Text }), { maxItems: 100 }),
  rolls: Type.Array(object({ rollId: Uuid, output: Text }), { maxItems: 50 }),
});
export type RollOptions = Static<typeof RollOptions>;

export const PushOptions = object({
  canPush: Type.Boolean(),
  reason: nullable(Text),
  eligibleDiceIds: Type.Array(Text),
  revision: Revision,
  nextAttempt: Type.Integer({ minimum: 1 }),
  maxAttempts: Type.Integer({ minimum: 1 }),
});
export type PushOptions = Static<typeof PushOptions>;

export const Decks = Type.Array(
  object({
    deckId: Text,
    label: Text,
    total: Type.Integer({ minimum: 1, maximum: 200 }),
    remaining: Type.Integer({ minimum: 0, maximum: 200 }),
  }),
  { maxItems: 4 },
);
export const CharacterDecks = object({ decks: Decks });
export type CharacterDecks = Static<typeof CharacterDecks>;

const RollChoices = Type.Array(object({ rollId: Uuid, output: Text, total: Type.Number() }), {
  maxItems: 20,
});
export const ApplicableRolls = object({ rolls: RollChoices });
export type ApplicableRolls = Static<typeof ApplicableRolls>;

const CharacterEvent = object({
  eventId: Uuid,
  kind: Text,
  characterRevision: Revision,
  rollId: nullable(Uuid),
  roll: Type.Optional(Roll),
  payload: Type.Object({}, { additionalProperties: true }),
  requestId: Text,
  occurredAt: DateTime,
});
export const CharacterActivity = object({
  events: Type.Array(CharacterEvent),
  nextCursor: nullable(Cursor),
});
export type CharacterActivity = Static<typeof CharacterActivity>;

/** What happened to all characters that a person plays. */
export const PlayedActivity = object({
  events: Type.Array(
    object({ ...CharacterEvent.properties, character: object({ characterId: Uuid, name: Text }) }),
  ),
  nextCursor: nullable(Cursor),
});
export type PlayedActivity = Static<typeof PlayedActivity>;

/** What a person calls the rules that a character is built on. */
const RulesNames = object({
  systemName: Text,
  semanticVersion: Text,
  extensions: Type.Array(object({ name: Text, semanticVersion: Text }), { maxItems: 16 }),
});
export type RulesNames = Static<typeof RulesNames>;

export const CharacterPlay = object({
  character: CharacterSheet,
  view: CharacterViewV1Schema,
  ...shownRights,
  rules: RulesNames,
  campaignName: Type.Union([Text, Type.Null()], {
    description: "The campaign the character is in; null for a standalone character.",
  }),
  portrait: PortraitState,
  entryImages: Type.Array(
    object({ entryId: Uuid, revision: ImageRevision, image: ImageState.properties.image }),
    { description: "The entries that have or had a picture." },
  ),
  decks: Decks,
  applicableRolls: RollChoices,
});
export type CharacterPlay = Static<typeof CharacterPlay>;

/** What a person chooses before an action. */
export const actionChoices = {
  targetCharacterId: Type.Optional(Uuid),
  respondsTo: Type.Optional(Uuid),
  inputs: Type.Optional(Type.Record(DefinitionIdSchema, Scalar, { maxProperties: 64 })),
  audience: Type.Optional(RollAudienceV1Schema),
  entryId: Type.Optional(Uuid),
};

const rollParams = object({ characterId: Uuid, rollId: Uuid });
const read = { access: "characters:read" } as const;
const write = { access: "characters:write" } as const;

export const characterRollRoutes = {
  playCharacter: route({
    id: "playCharacter",
    method: "GET",
    path: "/characters/{characterId}/play",
    description:
      "Read what a client needs to draw a character's sheet: its values, the view, pictures, decks and the rolls that can be applied.",
    ...read,
    params: characterParams,
    success: { status: 200, schema: CharacterPlay },
  }),
  executeCharacterAction: route({
    id: "executeCharacterAction",
    method: "POST",
    path: "/characters/{characterId}/actions/{actionId}",
    description:
      "Run an action of the character, or one that an entry grants with entryId. The server rolls. Only a campaign character takes a target, a roll to respond to or another audience than owner_only.",
    ...write,
    params: object({ characterId: Uuid, actionId: DefinitionIdSchema }),
    body: object({
      ...actionChoices,
      ...revisionCommand,
    }),
    example: { inputs: {}, expectedRevision: 3, idempotencyKey: "roll-1" },
    success: { status: 200, schema: CharacterCommandResult },
  }),
  listCharacterRollOptions: route({
    id: "listCharacterRollOptions",
    method: "GET",
    path: "/characters/{characterId}/actions/{actionId}/roll-options",
    description:
      "List whom an action of a campaign character can be aimed at, and the rolls it can respond to.",
    ...read,
    params: object({ characterId: Uuid, actionId: DefinitionIdSchema }),
    query: object({ entryId: Type.Optional(Uuid) }),
    success: { status: 200, schema: RollOptions },
  }),
  readCharacterRoll: route({
    id: "readCharacterRoll",
    method: "GET",
    path: "/characters/{characterId}/rolls/{rollId}",
    description: "Read a saved roll you may see.",
    ...read,
    params: rollParams,
    success: { status: 200, schema: Roll },
  }),
  readRollPushOptions: route({
    id: "readRollPushOptions",
    method: "GET",
    path: "/characters/{characterId}/rolls/{rollId}/push-options",
    description: "Read whether a roll whose action allows pushes can be pushed, and which dice roll again.",
    ...read,
    params: rollParams,
    success: { status: 200, schema: PushOptions },
  }),
  pushCharacterRoll: route({
    id: "pushCharacterRoll",
    method: "POST",
    path: "/characters/{characterId}/rolls/{rollId}/push",
    description: "Push a saved roll. The answer is a new roll.",
    ...write,
    params: rollParams,
    body: object(revisionCommand),
    success: { status: 200, schema: CharacterCommandResult },
  }),
  listCharacterApplicableRolls: route({
    id: "listCharacterApplicableRolls",
    method: "GET",
    path: "/characters/{characterId}/applicable-rolls",
    description:
      "List up to 20 recent rolls with a positive total that can be applied to a resource. Drawn cards are none.",
    ...read,
    params: characterParams,
    success: { status: 200, schema: ApplicableRolls },
  }),
  listCharacterDecks: route({
    id: "listCharacterDecks",
    method: "GET",
    path: "/characters/{characterId}/decks",
    description:
      "List the card decks of the character's rules with the cards left. The characters of a campaign share its decks.",
    ...read,
    params: characterParams,
    success: { status: 200, schema: CharacterDecks },
  }),
  listPlayedActivity: route({
    id: "listPlayedActivity",
    method: "GET",
    path: "/characters/activity",
    description:
      "Read what happened to the characters you play, newest first, each where it is now, with the rolls you may see.",
    ...read,
    query: pageQuery(Cursor),
    success: { status: 200, schema: PlayedActivity },
  }),
  listCharacterActivity: route({
    id: "listCharacterActivity",
    method: "GET",
    path: "/characters/{characterId}/activity",
    description: "Read what happened to the character, newest first, with the rolls you may see.",
    ...read,
    params: characterParams,
    query: pageQuery(Cursor),
    success: { status: 200, schema: CharacterActivity },
  }),
} as const;
