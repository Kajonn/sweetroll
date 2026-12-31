import { ExtensionDocumentV1Schema, ExtensionPackageV1Schema } from "@sweetroll/rules/schema";
import { type Static, Type } from "@sinclair/typebox";

import {
  DateTime,
  IdempotencyKey,
  literals,
  Name,
  nullable,
  object,
  pageQuery,
  Revision,
  Text,
  Uuid,
} from "./common.ts";
import { publishedAs, route } from "./route.ts";
import { Access, Lifecycle, publishFields } from "./systems.ts";

/** An extension's finding; the path is a JSON Pointer into its document, or an ID the extension uses. */
export const ExtensionFinding = object({ code: Text, path: Text, message: Text });

const extensionProperties = {
  extensionId: Uuid,
  baseSystemId: Uuid,
  name: Text,
  access: Access,
  lifecycle: Lifecycle,
  owned: Type.Boolean(),
  createdAt: DateTime,
  updatedAt: DateTime,
};
export const Extension = object(extensionProperties);
export type Extension = Static<typeof Extension>;

const versionProperties = {
  versionId: Uuid,
  extensionId: Uuid,
  semanticVersion: Text,
  checksum: Text,
  releaseNotes: Text,
  lifecycle: literals("published", "deprecated"),
  builtAgainstVersionId: Uuid,
  createdAt: DateTime,
};
export const ExtensionVersion = object(versionProperties);
export type ExtensionVersion = Static<typeof ExtensionVersion>;

export const ExtensionPage = object({
  extensions: Type.Array(object({ ...extensionProperties, latestVersion: nullable(ExtensionVersion) })),
  nextCursor: nullable(Uuid),
});

export const ExtensionAssessment = object({
  ok: Type.Boolean(),
  diagnostics: Type.Array(ExtensionFinding),
  warnings: Type.Array(ExtensionFinding),
});
export type ExtensionAssessment = Static<typeof ExtensionAssessment>;

export const ExtensionWorkspace = object({
  extension: Extension,
  draft: nullable(
    object({
      revision: Revision,
      document: ExtensionDocumentV1Schema,
      baseVersionId: Uuid,
      sourceChecksum: Text,
      updatedBy: Uuid,
      updatedAt: DateTime,
    }),
  ),
  versions: Type.Array(ExtensionVersion),
  assessment: ExtensionAssessment,
});
export type ExtensionWorkspace = Static<typeof ExtensionWorkspace>;

export const ExtensionPreview = object({
  baseVersionId: Uuid,
  package: ExtensionPackageV1Schema,
  warnings: Type.Array(ExtensionFinding),
});

export const ExtensionPublication = object({ ...versionProperties, package: ExtensionPackageV1Schema });

const extensionParams = object({ extensionId: Uuid });
const systemParams = object({ systemId: Uuid });

export const extensionRoutes = {
  listSystemExtensions: route({
    id: "listSystemExtensions",
    method: "GET",
    path: "/systems/{systemId}/extensions",
    description:
      "List your own and the public extensions of a system you may read, each with its latest published version.",
    access: "systems:read",
    params: systemParams,
    query: pageQuery(Uuid),
    success: { status: 200, schema: ExtensionPage },
  }),
  createExtension: route({
    id: "createExtension",
    method: "POST",
    path: "/systems/{systemId}/extensions",
    description:
      "Create a private extension of a system, with an empty draft built on a published version you may use.",
    access: "systems:write",
    params: systemParams,
    body: object({ baseVersionId: Uuid, name: Name, idempotencyKey: IdempotencyKey }),
    example: {
      baseVersionId: "00000000-0000-4000-8000-000000000001",
      name: "Frost pack",
      idempotencyKey: "extension-1",
    },
    success: { status: 201, schema: ExtensionWorkspace },
  }),
  readExtension: route({
    id: "readExtension",
    method: "GET",
    path: "/extensions/{extensionId}",
    description:
      "Read one of your extensions: its draft, its published versions and the draft's assessment against its base version.",
    access: "systems:read",
    params: extensionParams,
    success: { status: 200, schema: ExtensionWorkspace },
  }),
  saveExtensionDraft: route({
    id: "saveExtensionDraft",
    method: "PUT",
    path: "/extensions/{extensionId}/draft",
    description:
      "Replace the draft at the supplied revision, optionally on another base version. The key is optional.",
    access: "systems:write",
    params: extensionParams,
    body: object({
      expectedRevision: Revision,
      document: publishedAs(Type.Object({}, { additionalProperties: true }), ExtensionDocumentV1Schema),
      baseVersionId: Type.Optional(Uuid),
      idempotencyKey: Type.Optional(IdempotencyKey),
    }),
    success: { status: 200, schema: ExtensionWorkspace },
    bodyLimit: 5 * 1024 * 1024 + 64 * 1024,
  }),
  previewExtensionDraft: route({
    id: "previewExtensionDraft",
    method: "POST",
    path: "/extensions/{extensionId}/preview",
    description: "Compile the current draft against its base version without publishing it.",
    access: "systems:write",
    params: extensionParams,
    success: { status: 200, schema: ExtensionPreview },
    bucket: "validate",
  }),
  publishExtensionVersion: route({
    id: "publishExtensionVersion",
    method: "POST",
    path: "/extensions/{extensionId}/publish",
    description: "Publish the exact draft revision as an immutable extension version.",
    access: "systems:write",
    params: extensionParams,
    body: object(publishFields),
    example: { expectedRevision: 2, semanticVersion: "1.0.0", idempotencyKey: "extension-publish-1" },
    success: { status: 201, schema: ExtensionPublication },
    bucket: "publish",
  }),
} as const;
