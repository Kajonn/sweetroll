import {
  DefinitionIdSchema,
  EntrySourceSchema,
  FieldV1Schema,
  TemplateKindSchema,
} from "@sweetroll/rules/schema";
import { type Static, Type } from "@sinclair/typebox";

import { CharacterMutation, characterParams, Quantity } from "./characters.ts";
import {
  FieldValue,
  FieldValues,
  literals,
  nullable,
  object,
  revisionCommand,
  Scalar,
  Text,
  Uuid,
} from "./common.ts";
import { route } from "./route.ts";

// Changing what is on a character's sheet: fields, resources and entries.

export const EntryTemplates = object({
  templates: Type.Array(
    object({
      id: Type.Union([DefinitionIdSchema, Uuid], { description: "A UUID for a campaign's template." }),
      label: Text,
      kind: TemplateKindSchema,
      source: Type.Optional(EntrySourceSchema),
      defaultQuantity: Type.Optional(Type.Integer({ minimum: 1 })),
      fields: Type.Array(FieldV1Schema),
      grantedActions: Type.Array(
        object({
          id: DefinitionIdSchema,
          label: Text,
          actionKind: literals("roll", "resourceBump"),
          target: Type.Optional(
            object({
              entityId: DefinitionIdSchema,
              otherEntityIds: Type.Optional(Type.Array(DefinitionIdSchema, { maxItems: 8 })),
              optional: Type.Optional(Type.Literal(true)),
            }),
          ),
          respondsTo: Type.Optional(Type.Literal(true)),
          inputs: Type.Array(
            object({
              id: DefinitionIdSchema,
              label: Text,
              valueType: literals("integer", "decimal", "boolean", "text"),
              required: Type.Boolean(),
              default: Scalar,
            }),
          ),
        }),
      ),
    }),
  ),
});
export type EntryTemplates = Static<typeof EntryTemplates>;

const resourceParams = object({ characterId: Uuid, resourceId: DefinitionIdSchema });
const entryParams = object({ characterId: Uuid, entryId: Uuid });
export const ResourceNumber = Type.Number({ minimum: -1e9, maximum: 1e9 });

/** What a new entry is made of. */
export const newEntry = {
  entryId: Uuid,
  slotId: DefinitionIdSchema,
  templateId: nullable(DefinitionIdSchema),
  values: Type.Optional(FieldValues),
  quantity: Type.Optional(Quantity),
  source: Type.Optional(
    Type.Union(EntrySourceSchema.anyOf, {
      description:
        "The template's source from GET /characters/{characterId}/templates. An extension's item also names its extensionId; a campaign's item has a null templateId and no values or quantity.",
    }),
  ),
  extensionId: Type.Optional({ ...Uuid, description: "The extension the template is from." }),
};
export const entryChanges = {
  slotId: Type.Optional(DefinitionIdSchema),
  values: Type.Optional(FieldValues),
  quantity: Type.Optional(Quantity),
};
export const resourceAmounts = {
  current: Type.Optional(ResourceNumber),
  max: Type.Optional(ResourceNumber),
};

const read = { access: "characters:read" } as const;
const write = { access: "characters:write" } as const;
const mutation = { status: 200, schema: CharacterMutation } as const;

export const characterEditRoutes = {
  setCharacterField: route({
    id: "setCharacterField",
    method: "POST",
    path: "/characters/{characterId}/fields/{fieldId}/set",
    description: "Set one editable field.",
    ...write,
    params: object({ characterId: Uuid, fieldId: DefinitionIdSchema }),
    body: object({ value: FieldValue, ...revisionCommand }),
    example: { value: 14, expectedRevision: 1, idempotencyKey: "field-set-1" },
    success: mutation,
  }),
  bumpCharacterResource: route({
    id: "bumpCharacterResource",
    method: "POST",
    path: "/characters/{characterId}/resources/{resourceId}/bump",
    description: "Change a resource by one of its steps.",
    ...write,
    params: resourceParams,
    body: object({ direction: literals("up", "down"), ...revisionCommand }),
    success: mutation,
  }),
  adjustCharacterResource: route({
    id: "adjustCharacterResource",
    method: "POST",
    path: "/characters/{characterId}/resources/{resourceId}/adjust",
    description:
      "Add an amount to a resource, or subtract a negative one. The result stops at the resource's minimum and the character's maximum.",
    ...write,
    params: resourceParams,
    body: object({ delta: ResourceNumber, ...revisionCommand }),
    example: { delta: -17, expectedRevision: 3, idempotencyKey: "damage-1" },
    success: mutation,
  }),
  applyRollToCharacterResource: route({
    id: "applyRollToCharacterResource",
    method: "POST",
    path: "/characters/{characterId}/resources/{resourceId}/apply-roll",
    description:
      "Subtract a saved roll's total from a resource (damage, spending) or add it (healing). A roll never changes a character by itself.",
    ...write,
    params: resourceParams,
    body: object({
      rollId: Uuid,
      direction: Type.Union([Type.Literal("subtract"), Type.Literal("add")], {
        description: "subtract for damage or spending, add for healing",
      }),
      ...revisionCommand,
    }),
    example: {
      rollId: "00000000-0000-4000-8000-000000000001",
      direction: "subtract",
      expectedRevision: 3,
      idempotencyKey: "damage-roll-1",
    },
    success: mutation,
  }),
  setCharacterResource: route({
    id: "setCharacterResource",
    method: "PUT",
    path: "/characters/{characterId}/resources/{resourceId}",
    description:
      "Set a resource's current value, its editable maximum, or both. A computed maximum follows its formula. A lower maximum lowers the current value with it.",
    ...write,
    params: resourceParams,
    body: object({
      ...resourceAmounts,
      ...revisionCommand,
    }),
    example: { max: 24, expectedRevision: 4, idempotencyKey: "level-up-hp" },
    success: mutation,
  }),
  addCharacterEntry: route({
    id: "addCharacterEntry",
    method: "POST",
    path: "/characters/{characterId}/entries",
    description:
      "Put an entry in a slot: from a template of the character's rules, or a personal one with a null template ID.",
    ...write,
    params: characterParams,
    body: object({
      ...newEntry,
      ...revisionCommand,
    }),
    success: mutation,
  }),
  updateCharacterEntry: route({
    id: "updateCharacterEntry",
    method: "PATCH",
    path: "/characters/{characterId}/entries/{entryId}",
    description: "Change some of an entry's values, its quantity, or its slot.",
    ...write,
    params: entryParams,
    body: object({
      ...entryChanges,
      ...revisionCommand,
    }),
    success: mutation,
  }),
  removeCharacterEntry: route({
    id: "removeCharacterEntry",
    method: "DELETE",
    path: "/characters/{characterId}/entries/{entryId}",
    description: "Take an entry off the character.",
    ...write,
    params: entryParams,
    body: object(revisionCommand),
    success: mutation,
  }),
  listCharacterEntryTemplates: route({
    id: "listCharacterEntryTemplates",
    method: "GET",
    path: "/characters/{characterId}/templates",
    description: "List the templates the character's entries may use, with the actions they grant.",
    ...read,
    params: characterParams,
    success: { status: 200, schema: EntryTemplates },
  }),
} as const;
