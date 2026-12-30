import { type Static, Type } from "@sinclair/typebox";

import { CharacterMutation, characterParams, CharacterSheet, ExtensionRefs } from "./characters.ts";
import { DateTime, literals, nullable, object, Revision, revisionCommand, Text, Uuid } from "./common.ts";
import { route } from "./route.ts";

// The rules a character is built on: a version of a system with versions of
// its extensions. One command changes one of them, or goes back to the rules
// before the last change.

export const Composition = object({
  systemVersionId: Uuid,
  extensions: Type.Array(ExtensionRefs.items, { maxItems: 16 }),
});
export type Composition = Static<typeof Composition>;

export const VersionChoice = object({
  versionId: Uuid,
  systemId: Uuid,
  semanticVersion: Text,
  releaseNotes: Text,
  createdAt: DateTime,
});
export type VersionChoice = Static<typeof VersionChoice>;

export const ExtensionChoice = object({
  extensionId: Uuid,
  name: Text,
  version: VersionChoice,
  upgrades: Type.Array(VersionChoice),
});
export type ExtensionChoice = Static<typeof ExtensionChoice>;

export const CompositionDescription = object({
  systemVersion: VersionChoice,
  extensions: Type.Array(ExtensionChoice),
});
export type CompositionDescription = Static<typeof CompositionDescription>;

export const CompositionOptions = object({
  current: CompositionDescription,
  revertTo: nullable(CompositionDescription),
  systemUpgrades: Type.Array(VersionChoice),
  available: Type.Array(ExtensionChoice),
});
export type CompositionOptions = Static<typeof CompositionOptions>;

export const CompositionChange = Type.Union([
  object({ kind: Type.Literal("revert") }),
  object({ kind: Type.Literal("system_upgrade"), fromVersionId: Uuid, toVersionId: Uuid }),
  object({ kind: Type.Literal("extension_add"), extensionId: Uuid, versionId: Uuid }),
  object({ kind: Type.Literal("extension_remove"), extensionId: Uuid, versionId: Uuid }),
  object({
    kind: Type.Literal("extension_upgrade"),
    extensionId: Uuid,
    fromVersionId: Uuid,
    toVersionId: Uuid,
  }),
]);
export type CompositionChange = Static<typeof CompositionChange>;

export const ChangeDirection = literals("upgrade", "revert");

export const VersionChangeReport = object({
  ok: Type.Boolean(),
  direction: ChangeDirection,
  fromVersionId: Uuid,
  toVersionId: Uuid,
  packageFindings: Type.Array(
    object({ code: Text, path: Text, message: Text, affectsCharacter: Type.Boolean() }),
  ),
  blockers: Type.Array(
    object({
      code: Text,
      message: Text,
      definitionId: Type.Optional(Text),
      entryId: Type.Optional(Text),
    }),
  ),
  addedFields: Type.Array(Text),
  droppedFields: Type.Array(Text),
  changedEntries: Type.Array(
    object({
      entryId: Text,
      templateId: Text,
      updatedFields: Type.Array(Text),
      keptFields: Type.Array(Text),
      addedFields: Type.Array(Text),
      droppedFields: Type.Array(Text),
      imageUpdated: Type.Boolean(),
    }),
  ),
  validations: CharacterSheet.properties.validations,
});

export const CharacterCompositionCheck = object({
  revision: Revision,
  direction: ChangeDirection,
  change: CompositionChange,
  report: VersionChangeReport,
});
export type CharacterCompositionCheck = Static<typeof CharacterCompositionCheck>;

export const characterCompositionRoutes = {
  readCharacterCompositionOptions: route({
    id: "readCharacterCompositionOptions",
    method: "GET",
    path: "/characters/{characterId}/composition-options",
    description:
      "Read a standalone character's rules, the rules it can go back to, later versions, and extensions it can add.",
    access: "characters:read",
    params: characterParams,
    success: { status: 200, schema: CompositionOptions },
  }),
  checkCharacterComposition: route({
    id: "checkCharacterComposition",
    method: "POST",
    path: "/characters/{characterId}/composition-check",
    description: "Try one change of rules, or going back, without saving it.",
    access: "characters:read",
    params: characterParams,
    body: object({ target: Composition }),
    success: { status: 200, schema: CharacterCompositionCheck },
  }),
  changeCharacterComposition: route({
    id: "changeCharacterComposition",
    method: "POST",
    path: "/characters/{characterId}/composition",
    description:
      "Change the version or one extension of a standalone character, or go back to its rules before the last change.",
    access: "characters:write",
    params: characterParams,
    body: object({ target: Composition, ...revisionCommand }),
    success: { status: 200, schema: CharacterMutation },
  }),
} as const;
