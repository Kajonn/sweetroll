import {
  BooleanFieldV1Schema,
  DecimalFieldV1Schema,
  DefinitionIdSchema,
  EntrySourceSchema,
  FieldV1Schema,
  IntegerFieldV1Schema,
  MultiChoiceFieldV1Schema,
  ResourceFieldV1Schema,
  SingleChoiceFieldV1Schema,
  SlotDefinitionV1Schema,
  TemplateKindSchema,
  TextFieldV1Schema,
} from "@sweetroll/rules/schema";
import { type Static, Type } from "@sinclair/typebox";

import {
  Cursor,
  DateTime,
  FieldValues,
  IdempotencyKey,
  literals,
  Name,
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
import { Lifecycle, ReferenceDataList, ReferenceDataset } from "./systems.ts";

// Characters: choosing their rules, creating, reading and managing them.

export const ExtensionRefs = Type.Array(object({ extensionId: Uuid, versionId: Uuid }), {
  maxItems: 16,
  description: "Extension versions the character is built on, in addition to systemVersionId.",
});

export const CreationVersions = object({
  versions: Type.Array(
    object({ versionId: Uuid, systemId: Uuid, systemName: Text, semanticVersion: Text, createdAt: DateTime }),
  ),
  nextCursor: nullable(Cursor),
});

export const CreationOptions = object({
  versionId: Uuid,
  systemId: Uuid,
  systemName: Text,
  semanticVersion: Text,
  packageChecksum: Text,
  templates: Type.Array(
    object({
      id: DefinitionIdSchema,
      label: Text,
      kind: TemplateKindSchema,
      description: Type.Optional(Text),
      fields: Type.Array(FieldV1Schema),
    }),
  ),
  entities: Type.Array(
    object({
      id: DefinitionIdSchema,
      label: Text,
      kind: literals("playable", "npc"),
      presets: Type.Optional(
        Type.Array(object({ id: DefinitionIdSchema, label: Text }), {
          maxItems: 1000,
          description: "Ready-made characters of this entity.",
        }),
      ),
      slots: Type.Array(SlotDefinitionV1Schema),
      fields: Type.Array(
        Type.Union([
          TextFieldV1Schema,
          IntegerFieldV1Schema,
          DecimalFieldV1Schema,
          BooleanFieldV1Schema,
          SingleChoiceFieldV1Schema,
          MultiChoiceFieldV1Schema,
          ResourceFieldV1Schema,
        ]),
      ),
    }),
  ),
  extensions: Type.Optional(
    Type.Array(object({ extensionId: Uuid, name: Text, versionId: Uuid, semanticVersion: Text }), {
      maxItems: 100,
      description:
        "Owned and public extensions of the system, at their latest version, that fit this version.",
    }),
  ),
});
export type CreationOptions = Static<typeof CreationOptions>;

const summaryProperties = {
  characterId: Uuid,
  name: Text,
  systemVersionId: Uuid,
  entityDefinitionId: DefinitionIdSchema,
  revision: Revision,
  lifecycle: Lifecycle,
  updatedAt: DateTime,
};
export const CharacterSummary = object(summaryProperties);
export type CharacterSummary = Static<typeof CharacterSummary>;
export const CharacterPage = object({
  characters: Type.Array(CharacterSummary),
  nextCursor: nullable(Cursor),
});
export type CharacterPage = Static<typeof CharacterPage>;

export const shownRights = {
  playable: Type.Boolean({ description: "False while the character or its campaign is archived." }),
  rights: object({
    manage: Type.Boolean({ description: "Archive and recover it." }),
    own: Type.Boolean({ description: "Copy it, hand it over and move it to other rules." }),
  }),
};

/** One of the characters that a person plays, with what a list says about it. */
const LibraryCharacter = object({
  characterId: Uuid,
  name: Text,
  systemName: Text,
  campaign: nullable(object({ campaignId: Uuid, title: Text })),
  portraitFileId: Type.Union([Uuid, Type.Null()], { description: "The picture; null when it has none." }),
  revision: Revision,
  lifecycle: Lifecycle,
  ...shownRights,
  updatedAt: DateTime,
});
export type LibraryCharacter = Static<typeof LibraryCharacter>;
export const CharacterLibrary = object({
  characters: Type.Array(LibraryCharacter),
  nextCursor: nullable(Cursor),
});
export type CharacterLibrary = Static<typeof CharacterLibrary>;

export const Quantity = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });

export const CharacterSheet = object({
  ...summaryProperties,
  createdAt: DateTime,
  ownerId: Type.Union([Uuid, Type.Null()], {
    description: "The owner of a standalone character; null in a campaign.",
  }),
  campaign: Type.Union(
    [
      object({
        campaignId: Uuid,
        controllers: Type.Array(Uuid, { description: "Active members who control the character." }),
        placementGeneration: Type.Integer({ minimum: 0 }),
        returnOwnerId: Type.Union([Uuid, Type.Null()], {
          description:
            "The account the character goes back to when it leaves; null when made in the campaign.",
        }),
      }),
      Type.Null(),
    ],
    { description: "The campaign the character is in; null for a standalone character." },
  ),
  extensions: ExtensionRefs,
  values: FieldValues,
  entries: Type.Array(
    object({
      entryId: Uuid,
      slotId: DefinitionIdSchema,
      templateId: nullable(DefinitionIdSchema),
      values: FieldValues,
      quantity: Type.Optional(Quantity),
      derivedValues: Type.Optional(
        Type.Record(DefinitionIdSchema, Scalar, {
          description: "Computed template fields of the entry; absent when the template has none.",
        }),
      ),
      extensionId: Type.Optional({ ...Uuid, description: "The extension the entry's template is from." }),
      source: Type.Optional(EntrySourceSchema),
    }),
  ),
  derivedValues: Type.Record(DefinitionIdSchema, Scalar),
  validations: Type.Array(
    object({
      validationId: DefinitionIdSchema,
      targetDefinitionId: DefinitionIdSchema,
      message: Text,
      severity: literals("warning", "error"),
    }),
  ),
});
export type CharacterSheet = Static<typeof CharacterSheet>;

export const CharacterMutation = object({ characterId: Uuid, revision: Revision });
export type CharacterMutation = Static<typeof CharacterMutation>;

export const CharacterExport = object({
  schemaVersion: Type.Literal("1.0"),
  mediaType: Type.Literal("application/vnd.sweetroll.character+json;version=1"),
  characterId: Uuid,
  name: Text,
  entityDefinitionId: DefinitionIdSchema,
  lifecycle: Lifecycle,
  createdAt: DateTime,
  updatedAt: DateTime,
  systemVersionId: Uuid,
  extensions: Type.Optional(ExtensionRefs),
  packageChecksum: Text,
  revision: Revision,
  state: object({
    schemaVersion: Type.Literal("1.0"),
    values: Type.Object({}, { additionalProperties: true }),
    entries: Type.Record(Text, Type.Object({}, { additionalProperties: true })),
  }),
});
export type CharacterExport = Static<typeof CharacterExport>;

export const characterParams = object({ characterId: Uuid });

const read = { access: "characters:read" } as const;
const write = { access: "characters:write" } as const;

export const characterRoutes = {
  listCharacterCreationVersions: route({
    id: "listCharacterCreationVersions",
    method: "GET",
    path: "/characters/creation-versions",
    description: "List the published versions of your own and of public systems that new characters may use.",
    ...read,
    query: object({
      ...pageQuery(Cursor).properties,
      q: Type.Optional(Type.String({ maxLength: 120 })),
      systemId: Type.Optional(Uuid),
      latest: Type.Optional(
        Type.Boolean({ description: "Only the newest version of each system, so that each is listed once." }),
      ),
    }),
    success: { status: 200, schema: CreationVersions },
  }),
  getCharacterCreationOptions: route({
    id: "getCharacterCreationOptions",
    method: "GET",
    path: "/characters/creation-options",
    description:
      "Read the entities, writable fields and extensions of a version you may use, including known link-only versions.",
    ...read,
    query: object({ systemVersionId: Uuid }),
    success: { status: 200, schema: CreationOptions },
  }),
  listCharacters: route({
    id: "listCharacters",
    method: "GET",
    path: "/characters",
    description: "List your standalone characters, the last changed first.",
    ...read,
    query: pageQuery(Cursor),
    success: { status: 200, schema: CharacterPage },
  }),
  readCharacterLibrary: route({
    id: "readCharacterLibrary",
    method: "GET",
    path: "/characters/library",
    description:
      "List the characters you play, the last changed first: your standalone characters and the ones you control in campaigns.",
    ...read,
    query: object({ ...pageQuery(Cursor).properties, lifecycle: Type.Optional(Lifecycle) }),
    success: { status: 200, schema: CharacterLibrary },
  }),
  createCharacter: route({
    id: "createCharacter",
    method: "POST",
    path: "/characters",
    description: "Create a standalone character on a published version.",
    ...write,
    body: object({
      systemVersionId: Uuid,
      entityDefinitionId: DefinitionIdSchema,
      name: Name,
      initialValues: Type.Optional(FieldValues),
      presetId: Type.Optional({
        ...DefinitionIdSchema,
        description: "A ready-made character of the entity. Its values are copied, then initialValues apply.",
      }),
      extensions: Type.Optional(ExtensionRefs),
      idempotencyKey: IdempotencyKey,
    }),
    example: {
      name: "Rowan",
      systemVersionId: "00000000-0000-4000-8000-000000000001",
      entityDefinitionId: "character",
      initialValues: { ability: 12 },
      idempotencyKey: "character-create-1",
    },
    success: { status: 201, schema: CharacterMutation },
  }),
  readCharacter: route({
    id: "readCharacter",
    method: "GET",
    path: "/characters/{characterId}",
    description: "Read the stored and derived values of a character you may read, and where it is.",
    ...read,
    params: characterParams,
    success: { status: 200, schema: CharacterSheet },
  }),
  manageCharacter: route({
    id: "manageCharacter",
    method: "PATCH",
    path: "/characters/{characterId}",
    description: "Rename, archive or recover a character. An archived character cannot be played.",
    ...write,
    params: characterParams,
    body: Type.Union([
      object({ command: Type.Literal("rename"), name: Name, ...revisionCommand }),
      object({ command: Type.Literal("archive"), ...revisionCommand }),
      object({ command: Type.Literal("recover"), ...revisionCommand }),
    ]),
    example: {
      command: "rename",
      name: "Rowan the Bold",
      expectedRevision: 3,
      idempotencyKey: "rename-1",
    },
    success: {
      status: 200,
      schema: object({
        characterId: Uuid,
        revision: Revision,
        roll: Type.Null({ description: "Always null: managing a character rolls nothing." }),
        nominal: Type.Null({ description: "Always null." }),
      }),
    },
  }),
  duplicateCharacter: route({
    id: "duplicateCharacter",
    method: "POST",
    path: "/characters/{characterId}/duplicate",
    description: "Create a standalone copy of a character, with its images and without its history.",
    ...write,
    params: characterParams,
    body: object({ idempotencyKey: IdempotencyKey }),
    success: { status: 201, schema: CharacterMutation },
  }),
  transferCharacter: route({
    id: "transferCharacter",
    method: "POST",
    path: "/characters/{characterId}/ownership-transfer",
    description: "Hand a standalone character with its history to another account. You lose access.",
    ...write,
    params: characterParams,
    body: object({ toUserId: Uuid, ...revisionCommand }),
    success: { status: 200, schema: CharacterMutation },
  }),
  exportCharacter: route({
    id: "exportCharacter",
    method: "POST",
    path: "/characters/{characterId}/exports",
    description: "Export the character as it is now as a portable document.",
    ...read,
    params: characterParams,
    success: { status: 200, schema: CharacterExport },
  }),
  listCharacterReferenceData: route({
    id: "listCharacterReferenceData",
    method: "GET",
    path: "/characters/{characterId}/reference-data",
    description: "List the reference tables (rules text, spells, classes) of the character's rules.",
    ...read,
    params: characterParams,
    success: { status: 200, schema: ReferenceDataList },
  }),
  readCharacterReferenceDataset: route({
    id: "readCharacterReferenceDataset",
    method: "GET",
    path: "/characters/{characterId}/reference-data/{datasetId}",
    description: "Read one reference table of the character's rules.",
    ...read,
    params: object({
      characterId: Uuid,
      datasetId: Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]{0,63}$" }),
    }),
    success: { status: 200, schema: ReferenceDataset },
  }),
} as const;
