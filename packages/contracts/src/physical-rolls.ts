import { MOST_DICE } from "@sweetroll/rules/dice";
import { RollAudienceV1Schema } from "@sweetroll/rules/documents";
import { DefinitionIdSchema } from "@sweetroll/rules/schema";
import { type Static, Type } from "@sinclair/typebox";

import { campaignParams } from "./campaigns.ts";
import { CharacterCommandResult, characterRollRoutes } from "./character-rolls.ts";
import { characterParams } from "./characters.ts";
import { DateTime, nullable, object, revisionCommand, Text, Uuid } from "./common.ts";
import { route } from "./route.ts";

// Simulated dice. The server prepares a throw, the client lets the dice settle
// and sends how they lie, and the server reads the roll from that.

const vector = { x: Type.Number(), y: Type.Number(), z: Type.Number() };
const Vector = object(vector);
const Orientation = object({ ...vector, w: Type.Number() });

export const DiceLaunch = object({
  version: Type.Literal("rapier-v2"),
  seed: Type.Integer({ minimum: 0, maximum: 4_294_967_295 }),
  startsAt: DateTime,
  bodies: Type.Array(
    object({
      position: Vector,
      orientation: Orientation,
      linearVelocity: Vector,
      angularVelocity: Vector,
    }),
    { minItems: 1, maxItems: MOST_DICE },
  ),
});

export const Settlement = object({
  tick: Type.Integer({ minimum: 1, maximum: 3600 }),
  dice: Type.Array(
    object({
      id: Type.String({ minLength: 1, maxLength: 256 }),
      value: Type.Integer({ minimum: 1, maximum: 20 }),
      position: Vector,
      orientation: Orientation,
    }),
    { minItems: 1, maxItems: MOST_DICE },
  ),
});
export type Settlement = Static<typeof Settlement>;

const Sides = Type.Union(([4, 6, 8, 10, 12, 20] as const).map((sides) => Type.Literal(sides)));
const thrown = {
  attemptId: Uuid,
  audience: RollAudienceV1Schema,
  color: Type.String({ pattern: "^#[0-9A-Fa-f]{6}$" }),
  expiresAt: DateTime,
  dice: Type.Array(object({ id: Text, groupId: Text, sides: Sides })),
  launch: DiceLaunch,
};
export const PreparedThrow = object({
  attempt: Type.Union([object(thrown), Type.Null()], {
    description: "null when these dice cannot be simulated; then roll the ordinary way.",
  }),
  serverTime: DateTime,
});
export type PreparedThrow = Static<typeof PreparedThrow>;

export const TableThrows = object({
  throws: Type.Array(
    object({
      ...thrown,
      actorId: Uuid,
      characterId: Uuid,
      settled: nullable(object({ ...Settlement.properties, rollId: Uuid })),
    }),
  ),
  serverTime: DateTime,
});
export type TableThrows = Static<typeof TableThrows>;

const write = { access: "characters:write" } as const;
const { inputs, ...action } = characterRollRoutes.executeCharacterAction.body.properties;

export const physicalRollRoutes = {
  preparePhysicalRoll: route({
    id: "preparePhysicalRoll",
    method: "POST",
    path: "/characters/{characterId}/physical-rolls",
    description:
      "Prepare the dice of an action or a push. If the throw cannot be finished within a minute, send the ordinary command with the same key.",
    ...write,
    params: characterParams,
    body: Type.Union([
      object({
        kind: Type.Literal("executeAction"),
        actionId: DefinitionIdSchema,
        inputs: Type.Required(object({ inputs })).properties.inputs,
        ...action,
      }),
      object({ kind: Type.Literal("pushRoll"), parentRollId: Uuid, ...revisionCommand }),
    ]),
    success: { status: 200, schema: PreparedThrow },
  }),
  settlePhysicalRoll: route({
    id: "settlePhysicalRoll",
    method: "POST",
    path: "/characters/{characterId}/physical-rolls/{attemptId}/complete",
    description: "Roll with the dice as they lie.",
    ...write,
    params: object({ characterId: Uuid, attemptId: Uuid }),
    body: Settlement,
    success: { status: 200, schema: CharacterCommandResult },
  }),
  listTableThrows: route({
    id: "listTableThrows",
    method: "GET",
    path: "/campaigns/{campaignId}/physical-rolls",
    description: "Read the throws of the last minute that you may see, with how they landed.",
    access: ["campaigns:read", "characters:read"],
    params: campaignParams,
    success: { status: 200, schema: TableThrows },
  }),
} as const;
