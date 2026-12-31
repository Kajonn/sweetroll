import {
  DefinitionIdSchema,
  SystemDocumentV1Schema,
  SystemExportV1Schema,
  SystemPackageV1Schema,
} from "@sweetroll/rules/schema";
import { type Static, Type } from "@sinclair/typebox";

import {
  DateTime,
  Diagnostic,
  IdempotencyKey,
  IMAGE_BODY_LIMIT,
  ImageState,
  imageUpload,
  literals,
  Name,
  nullable,
  object,
  pageQuery,
  Revision,
  revisionCommand,
  Text,
  Uuid,
} from "./common.ts";
import { publishedAs, route } from "./route.ts";

/** A document may be 5 MiB; the rest leaves room for the command's own fields. */
const DOCUMENT_BODY_LIMIT = 5 * 1024 * 1024 + 64 * 1024;
const IMPORT_MAX_LENGTH = 16 * 1024 * 1024;

export const Access = literals("private", "link", "public");
export type Access = Static<typeof Access>;
export const Lifecycle = literals("active", "archived");
export type Lifecycle = Static<typeof Lifecycle>;

export const System = object({
  systemId: Uuid,
  name: Text,
  access: Access,
  lifecycle: Lifecycle,
  createdAt: DateTime,
  updatedAt: DateTime,
});
export type System = Static<typeof System>;

export const SystemPage = object({ systems: Type.Array(System), nextCursor: nullable(Uuid) });

export const Assessment = object({ valid: Type.Boolean(), diagnostics: Type.Array(Diagnostic) });
export type Assessment = Static<typeof Assessment>;

const publicationProperties = {
  systemId: Uuid,
  versionId: Uuid,
  semanticVersion: Text,
  checksum: Text,
  releaseNotes: Text,
  createdAt: DateTime,
  lifecycle: literals("published", "deprecated"),
};
export const Publication = object(publicationProperties);
export type Publication = Static<typeof Publication>;

/** What a version was published from, to be read by whoever builds on it. */
export const VersionDocument = object({ ...publicationProperties, document: SystemDocumentV1Schema });
export type VersionDocument = Static<typeof VersionDocument>;

export const Workspace = object({
  system: System,
  draft: nullable(object({ revision: Revision, document: SystemDocumentV1Schema, updatedAt: DateTime })),
  versions: Type.Array(Publication),
  assessment: Assessment,
});
export type Workspace = Static<typeof Workspace>;

export const Preview = object({
  systemId: Uuid,
  sourceRevision: Revision,
  package: SystemPackageV1Schema,
});

export const VersionList = object({ versions: Type.Array(Publication) });
export const Sharing = object({ systemId: Uuid, access: Access });
export const SystemLifecycle = object({
  systemId: Uuid,
  lifecycle: nullable(Lifecycle),
  access: nullable(Access),
});
export const DeletedSystem = object({ systemId: Uuid });
export const StarterTemplates = object({
  templates: Type.Array(object({ versionId: Uuid, name: Text })),
});

export const ReferenceDataList = object({
  datasets: Type.Array(
    object({ datasetId: Text, label: Text, records: Type.Integer({ minimum: 0, maximum: 1000 }) }),
    { maxItems: 64 },
  ),
});
export const ReferenceDataset = object({
  dataset: object({
    datasetId: Text,
    label: Text,
    records: Type.Array(
      object({
        id: Text,
        label: Text,
        values: Type.Record(Text, Type.Union([Text, Type.Number(), Type.Boolean(), Type.Null()])),
      }),
      { maxItems: 1000 },
    ),
  }),
});

export const SemanticVersion = Type.String({
  maxLength: 32,
  pattern: "^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$",
});
export const publishFields = {
  ...revisionCommand,
  semanticVersion: SemanticVersion,
  releaseNotes: Type.Optional(Type.String({ maxLength: 10_000 })),
  acknowledgeBreaking: Type.Optional(Type.Boolean()),
};

const systemParams = object({ systemId: Uuid });
const versionParams = object({ versionId: Uuid });
const templateParams = object({ systemId: Uuid, templateId: DefinitionIdSchema });
const draftImageParams = object({ systemId: Uuid, templateId: DefinitionIdSchema, fileId: Uuid });
const versionImageParams = object({ versionId: Uuid, templateId: DefinitionIdSchema, fileId: Uuid });

const SystemDocumentInput = publishedAs(
  Type.Object({}, { additionalProperties: true }),
  SystemDocumentV1Schema,
);

const image = { status: 200, binary: true } as const;

export const systemRoutes = {
  listSystems: route({
    id: "listSystems",
    method: "GET",
    path: "/systems",
    description: "List your own systems, newest first.",
    access: "systems:read",
    query: pageQuery(Uuid),
    success: { status: 200, schema: SystemPage },
  }),
  createSystem: route({
    id: "createSystem",
    method: "POST",
    path: "/systems",
    description:
      "Create a private system: blank, from a version of one of your systems or a starter template, or from an export.",
    access: "systems:write",
    body: Type.Union([
      object({ name: Name, idempotencyKey: IdempotencyKey }),
      object({
        source: Type.Union([
          object({ kind: Type.Literal("clone"), versionId: Uuid }),
          object({
            kind: Type.Literal("import"),
            content: Type.String({ minLength: 1, maxLength: IMPORT_MAX_LENGTH }),
          }),
        ]),
        idempotencyKey: IdempotencyKey,
      }),
    ]),
    example: { name: "Wayfarer", idempotencyKey: "create-1" },
    success: { status: 201, schema: Workspace },
    bodyLimit: 18 * 1024 * 1024,
  }),
  validateSystem: route({
    id: "validateSystem",
    method: "POST",
    path: "/systems/validate",
    description: "Check a document without saving it.",
    access: "systems:write",
    body: object({ document: SystemDocumentInput }),
    success: { status: 200, schema: Assessment },
    bodyLimit: DOCUMENT_BODY_LIMIT,
    bucket: "validate",
  }),
  readSystem: route({
    id: "readSystem",
    method: "GET",
    path: "/systems/{systemId}",
    description: "Read one of your systems: its draft, its published versions and the draft's assessment.",
    access: "systems:read",
    params: systemParams,
    success: { status: 200, schema: Workspace },
  }),
  saveSystemDraft: route({
    id: "saveSystemDraft",
    method: "PUT",
    path: "/systems/{systemId}/draft",
    description:
      "Replace the draft at the supplied revision. A document with wrong formulas is saved with its findings; one with a wrong shape is refused. The key is optional.",
    access: "systems:write",
    params: systemParams,
    body: object({
      expectedRevision: nullable(Revision),
      document: SystemDocumentInput,
      idempotencyKey: Type.Optional(IdempotencyKey),
    }),
    success: { status: 200, schema: Workspace },
    bodyLimit: DOCUMENT_BODY_LIMIT,
  }),
  previewSystemDraft: route({
    id: "previewSystemDraft",
    method: "POST",
    path: "/systems/{systemId}/preview",
    description: "Compile the current draft without publishing or storing it.",
    access: "systems:write",
    params: systemParams,
    success: { status: 200, schema: Preview },
    bucket: "validate",
  }),
  publishSystemVersion: route({
    id: "publishSystemVersion",
    method: "POST",
    path: "/systems/{systemId}/publish",
    description:
      "Publish the exact draft revision as an immutable version. A breaking change needs an acknowledgement and a higher major version.",
    access: "systems:write",
    params: systemParams,
    body: object(publishFields),
    example: { expectedRevision: 2, semanticVersion: "1.0.0", idempotencyKey: "publish-1" },
    success: { status: 201, schema: Publication },
    bucket: "publish",
  }),
  listSystemVersions: route({
    id: "listSystemVersions",
    method: "GET",
    path: "/systems/{systemId}/versions",
    description: "List the published versions of one of your systems, newest first.",
    access: "systems:read",
    params: systemParams,
    success: { status: 200, schema: VersionList },
  }),
  setSystemSharing: route({
    id: "setSystemSharing",
    method: "PUT",
    path: "/systems/{systemId}/sharing",
    description: "Set who may use the published versions of one of your systems or extensions.",
    access: "systems:write",
    params: systemParams,
    body: object({ access: Access }),
    success: { status: 200, schema: Sharing },
  }),
  updateSystem: route({
    id: "updateSystem",
    method: "PATCH",
    path: "/systems/{systemId}",
    description:
      "Archive or recover one of your systems or extensions, and optionally change its access. Send at least one field.",
    access: "systems:write",
    params: systemParams,
    body: object({ lifecycle: Type.Optional(Lifecycle), access: Type.Optional(Access) }),
    example: { lifecycle: "archived" },
    success: { status: 200, schema: SystemLifecycle },
  }),
  deleteSystem: route({
    id: "deleteSystem",
    method: "DELETE",
    path: "/systems/{systemId}",
    description: "Delete one of your systems or extensions that nothing uses.",
    access: "systems:write",
    params: systemParams,
    success: { status: 200, schema: DeletedSystem },
  }),
  deprecateSystemVersion: route({
    id: "deprecateSystemVersion",
    method: "PATCH",
    path: "/system-versions/{versionId}",
    description: "Refuse a published version for new use. What already uses it is not affected.",
    access: "systems:write",
    params: versionParams,
    body: object({ lifecycle: Type.Literal("deprecated") }),
    success: { status: 200, schema: Publication },
  }),
  readSystemVersion: route({
    id: "readSystemVersion",
    method: "GET",
    path: "/system-versions/{versionId}",
    description:
      "Read a published version of one of your systems as the document it was made from, for extensions that build on it. An export carries its images too.",
    access: "systems:read",
    params: versionParams,
    success: { status: 200, schema: VersionDocument },
  }),
  exportSystemVersion: route({
    id: "exportSystemVersion",
    method: "GET",
    path: "/system-versions/{versionId}/export",
    description: "Export a version of one of your systems with its images, without account identifiers.",
    access: "systems:read",
    params: versionParams,
    success: { status: 200, schema: SystemExportV1Schema },
  }),
  listStarterTemplates: route({
    id: "listStarterTemplates",
    method: "GET",
    path: "/templates",
    description: "List the starter templates that anyone may clone.",
    access: "systems:read",
    success: { status: 200, schema: StarterTemplates },
  }),
  listVersionReferenceData: route({
    id: "listVersionReferenceData",
    method: "GET",
    path: "/system-versions/{versionId}/reference-data",
    description:
      "List the reference tables of a published version you may use, including known link-only versions.",
    access: "characters:read",
    params: versionParams,
    success: { status: 200, schema: ReferenceDataList },
  }),
  readVersionReferenceDataset: route({
    id: "readVersionReferenceDataset",
    method: "GET",
    path: "/system-versions/{versionId}/reference-data/{datasetId}",
    description: "Read one reference table and its records from a published version you may use.",
    access: "characters:read",
    params: object({
      versionId: Uuid,
      datasetId: Type.String({ minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9_]{0,63}$" }),
    }),
    success: { status: 200, schema: ReferenceDataset },
  }),
  readSystemItemImage: route({
    id: "readSystemItemImage",
    method: "GET",
    path: "/systems/{systemId}/templates/{templateId}/image",
    description: "Read the art of a draft template and the draft's revision.",
    access: "systems:read",
    params: templateParams,
    success: { status: 200, schema: ImageState },
  }),
  setSystemItemImage: route({
    id: "setSystemItemImage",
    method: "PUT",
    path: "/systems/{systemId}/templates/{templateId}/image",
    description: "Upload or replace the art of a draft template. Published versions keep theirs.",
    access: "systems:write",
    params: templateParams,
    body: object({ ...revisionCommand, ...imageUpload }),
    success: { status: 200, schema: ImageState },
    bodyLimit: IMAGE_BODY_LIMIT,
    bucket: "upload",
  }),
  removeSystemItemImage: route({
    id: "removeSystemItemImage",
    method: "DELETE",
    path: "/systems/{systemId}/templates/{templateId}/image",
    description: "Remove the art of a draft template. Published versions keep theirs.",
    access: "systems:write",
    params: templateParams,
    body: object(revisionCommand),
    success: { status: 200, schema: ImageState },
  }),
  downloadSystemDraftImage: route({
    id: "downloadSystemDraftImage",
    method: "GET",
    path: "/systems/{systemId}/templates/{templateId}/image/{fileId}",
    description: "Download draft template art.",
    access: "systems:read",
    params: draftImageParams,
    success: image,
  }),
  downloadSystemDraftImageThumbnail: route({
    id: "downloadSystemDraftImageThumbnail",
    method: "GET",
    path: "/systems/{systemId}/templates/{templateId}/image/{fileId}/thumbnail",
    description: "Download a WebP thumbnail of draft template art.",
    access: "systems:read",
    params: draftImageParams,
    success: image,
  }),
  downloadSystemVersionImage: route({
    id: "downloadSystemVersionImage",
    method: "GET",
    path: "/system-versions/{versionId}/templates/{templateId}/image/{fileId}",
    description: "Download template art from a published version you may use.",
    access: "systems:read",
    params: versionImageParams,
    success: image,
  }),
  downloadSystemVersionImageThumbnail: route({
    id: "downloadSystemVersionImageThumbnail",
    method: "GET",
    path: "/system-versions/{versionId}/templates/{templateId}/image/{fileId}/thumbnail",
    description: "Download a WebP thumbnail of template art from a published version you may use.",
    access: "systems:read",
    params: versionImageParams,
    success: image,
  }),
} as const;
