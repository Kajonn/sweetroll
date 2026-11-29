import type { PhysicalCommand, Settlement } from "../../characters/physical-rolls.js";
import { BindingValueSchema } from "../../systems/implementation/rules/result.js";
import { SystemPresentationSchema } from "../../systems/implementation/package/schema/document.js";
import { characterImageHandlers, characterImageRoutes } from "./characterImages.js";
import { ImageDescriptorSchema } from "../../platform/image-attachment.js";
import { characterEntryImageHandlers, characterEntryImageRoutes } from "./characterEntryImages.js";
import {DieResultSchema, RollBreakdownSchema, PushResultSchema} from "../../systems/implementation/rules/result.js";
import { strictInputCompiler } from "./strictValidation.js";
import {EntrySourceSchema, EntrySnapshotSchema, type EntrySource} from "../../systems/implementation/package/schema/dynamic.js";
import { ApplicableRollsSchema, CharacterDecksSchema, ReferenceDataListSchema, ReferenceDatasetSchema, RollOptionsQuery, RollOptionsSchema } from "./roll-options.js";
import { Type, type TSchema } from "@sinclair/typebox";
import type { FastifyPluginCallback, FastifyReply, FastifyRequest } from "fastify";
import { FieldV1Schema } from "../../systems/implementation/package/schema/document.js";

import type { Composition } from "../../systems/runtime.js";
import type {
  CharacterCommand,
  CharacterError,
  CharacterManagementCommand,
  VersionChoice,
  CharacterView,
  Characters,
  CharacterCommandResult,
  CharacterActivityEvent,
} from "../../characters/index.js";

export type BuildCharactersRoutesInput = {
  characters: Characters;
};

const STATUS_BY_CODE: Record<CharacterError["code"], number> = {
  bad_request: 400,
  not_found: 404,
  conflict: 409,
  idempotency_mismatch: 409,
  command_in_progress: 409,
  invalid_value: 422,
  internal: 500,
  temporarily_unavailable: 503,
  // I6 Task 5: committed-but-undisclosable results are a non-sensitive
  // conflict, never a retry of the same key.
  result_unavailable: 409,
};

const badRequest = (message: string): CharacterError => ({ code: "bad_request", message });

// ---------------------------------------------------------------------------
// OpenAPI / TypeBox schemas
// ---------------------------------------------------------------------------

const UUID_FORMAT = "uuid";
const DATE_TIME_FORMAT = "date-time";

const RuntimeScalarDto = Type.Union([Type.String(), Type.Number(), Type.Boolean(), Type.Null()]);
const RuntimeValidationDto = Type.Object({
  validationId: Type.String(),
  severity: Type.Union([Type.Literal("error"), Type.Literal("warning")]),
  message: Type.String(),
  targetDefinitionId: Type.String(),
});
const RuntimeStateDto = Type.Object({
  schemaVersion: Type.Literal("1.0"),
  values: Type.Object({}, { additionalProperties: true }),
  entries: Type.Record(Type.String(), Type.Object({
    entryId: Type.String(),
    image: Type.Optional(ImageDescriptorSchema),
    slotId: Type.String(),
    templateId: Type.Union([Type.String(), Type.Null()]),
    extensionId: Type.Optional(Type.String({ format: UUID_FORMAT })),
    source:Type.Optional(EntrySourceSchema),snapshot:Type.Optional(EntrySnapshotSchema),
    values: Type.Object({}, { additionalProperties: true }),
    quantity: Type.Optional(Type.Integer({ minimum: 1 })),
  })),
});
const RecordDto = Type.Record(Type.String(), RuntimeScalarDto);

const ReconciliationDto = Type.Object({
  characterId: Type.String({ format: UUID_FORMAT }),
  baseRevision: Type.Union([Type.Integer(), Type.Null()]),
  revision: Type.Integer(),
  packageChecksum: Type.String(),
  projectionVersion: Type.Literal("1.0"),
  commandExecutionId: Type.String(),
  replayExpiresAt: Type.String({ format: DATE_TIME_FORMAT }),
  replayed: Type.Boolean(),
  changedDefinitionIds: Type.Array(Type.String()),
  activityCursor: Type.Union([Type.String(), Type.Null()]),
  cacheDisposition: Type.Union([Type.Literal("retain"), Type.Literal("replace"), Type.Literal("purge")]),
});

const ProjectionChoiceDto = Type.Object({ id: Type.String(), label: Type.String() });
const ProjectionFieldConstraintsDto = Type.Object({
  required: Type.Optional(Type.Boolean()),
  min: Type.Optional(Type.Number()),
  max: Type.Optional(Type.Number()),
  step: Type.Optional(Type.Number()),
  minLength: Type.Optional(Type.Integer()),
  maxLength: Type.Optional(Type.Integer()),
  options: Type.Optional(Type.Array(ProjectionChoiceDto)),
});
const ProjectionActionInputDto = Type.Object({
  id: Type.String(),
  label: Type.String(),
  valueType: Type.Union([
    Type.Literal("integer"),
    Type.Literal("decimal"),
    Type.Literal("boolean"),
    Type.Literal("text"),
  ]),
  required: Type.Boolean(),
  default: RuntimeScalarDto,
});
const ProjectionFieldDto = Type.Object({
    kind: Type.Literal("field"),
    id: Type.String(),
    fieldId: Type.String(),
    label: Type.String(),
    fieldKind: Type.Union([
      Type.Literal("text"),
      Type.Literal("integer"),
      Type.Literal("decimal"),
      Type.Literal("boolean"),
      Type.Literal("singleChoice"),
      Type.Literal("multiChoice"),
      Type.Literal("computed"),
      Type.Literal("image"),
    ]),
    value: Type.Union([Type.String(), Type.Number(), Type.Boolean(), Type.Null(), Type.Array(Type.String())]),
    editable: Type.Boolean(),
    constraints: ProjectionFieldConstraintsDto,
    validations: Type.Array(RuntimeValidationDto),
  });
const TemplateKindDto = Type.Union([
  Type.Literal("item"),
  Type.Literal("spell"),
  Type.Literal("talent"),
  Type.Literal("effect"),
]);
const ProjectedEntryDefinitionDto=Type.Object({
 id:Type.String(),label:Type.String(),kind:TemplateKindDto,
 fields:Type.Array(Type.Object({...ProjectionFieldConstraintsDto.properties,id:Type.String(),label:Type.String(),kind:Type.Union([Type.Literal("text"),Type.Literal("integer"),Type.Literal("decimal"),Type.Literal("boolean"),Type.Literal("singleChoice"),Type.Literal("multiChoice"),Type.Literal("resource")]),default:Type.Unknown()}),{maxItems:64}),
 grantedActions:Type.Array(Type.Object({id:Type.String(),label:Type.String(),kind:Type.Union([Type.Literal("roll"),Type.Literal("resourceBump")]),target:Type.Optional(Type.Object({ entityId: Type.String(), otherEntityIds: Type.Optional(Type.Array(Type.String(), { maxItems: 8 })), optional: Type.Optional(Type.Literal(true)) })),respondsTo:Type.Optional(Type.Literal(true)),inputs:Type.Array(ProjectionActionInputDto)}),{maxItems:16}),
});
const ProjectionSlotEntryDto = Type.Object({
  definition:Type.Optional(ProjectedEntryDefinitionDto),
  metadata:Type.Optional(Type.Object({name:Type.String(),description:Type.Optional(Type.String()),notes:Type.Optional(Type.String())})),
  source:Type.Optional(EntrySourceSchema),
  entryId: Type.String(),
  templateId: Type.Union([Type.String(), Type.Null()]),
  extensionId: Type.Optional(Type.String({ format: UUID_FORMAT })),
  label: Type.String(),
  values: Type.Object({}, { additionalProperties: true }),
  derived: Type.Optional(Type.Array(Type.Object({
    id: Type.String(), label: Type.String(), value: Type.Union([Type.String(), Type.Number(), Type.Boolean()]),
  }), { maxItems: 64 })),
  quantity: Type.Optional(Type.Integer({ minimum: 1 })),
});
const ProjectionElementDto = Type.Union([
  Type.Object({
    kind: Type.Literal("heading"),
    id: Type.String(),
    text: Type.String(),
    level: Type.Union([Type.Literal(2), Type.Literal(3)]),
  }),
  ProjectionFieldDto,
  Type.Object({
    kind: Type.Literal("resource"),
    id: Type.String(),
    resourceId: Type.String(),
    label: Type.String(),
    value: Type.Object({ current: Type.Number(), max: Type.Number() }),
    min: Type.Number(),
    max: Type.Number(),
    step: Type.Number(),
    resetTo: Type.Union([Type.Literal("min"), Type.Literal("max")]),
    computedMaximum: Type.Optional(Type.Boolean()),
    validations: Type.Array(RuntimeValidationDto),
  }),
  Type.Object({
    kind: Type.Literal("action"),
    id: Type.String(),
    actionId: Type.String(),
    label: Type.String(),
    actionKind: Type.Union([Type.Literal("roll"), Type.Literal("resourceBump"), Type.Literal("resourceBatch"), Type.Literal("draw"), Type.Literal("shuffle")]),
    deck: Type.Optional(Type.Object({
      deckId: Type.String(),
      label: Type.String(),
      count: Type.Optional(Type.Integer({ minimum: 1, maximum: 10 })),
    })),
    target: Type.Optional(Type.Object({ entityId: Type.String(), otherEntityIds: Type.Optional(Type.Array(Type.String(), { maxItems: 8 })), optional: Type.Optional(Type.Literal(true)) })),
    respondsTo: Type.Optional(Type.Literal(true)),
    inputs: Type.Array(ProjectionActionInputDto),
    validations: Type.Array(RuntimeValidationDto),
    // Task 7: set on synthetic granted-action elements projected after
    // their entry inside a slot. Absent = sheet-placed entity action.
    entryId: Type.Optional(Type.String()),
  }),
  Type.Object({
    kind: Type.Literal("slot"),
    id: Type.String(),
    slotId: Type.String(),
    label: Type.String(),
    accepts: Type.Array(TemplateKindDto),
    entries: Type.Array(ProjectionSlotEntryDto),
  }),
]);
const ProjectionDto = Type.Object({
  presentation: Type.Optional(SystemPresentationSchema),
  projectionVersion: Type.Literal("1.0"),
  systemId: Type.String({ format: UUID_FORMAT }),
  versionId: Type.String({ format: UUID_FORMAT }),
  packageChecksum: Type.String(),
  entityId: Type.String(),
  entityLabel: Type.String(),
  completionFields: Type.Optional(Type.Array(ProjectionFieldDto)),
  sheets: Type.Array(
    Type.Object({
      id: Type.String(),
      label: Type.String(),
      sections: Type.Array(
        Type.Object({
          id: Type.String(),
          label: Type.String(),
          elements: Type.Array(ProjectionElementDto),
        }),
      ),
    }),
  ),
  derivedValues: RecordDto,
  validations: Type.Array(RuntimeValidationDto),
});

/**
 * I6 Task 9: shared with the Campaigns adapter so placement responses reuse
 * the exact standalone wire shape (single source of truth, no DTO drift).
 */
// Design 6.8: extension versions a character is built on (identity only).
export const ExtensionRefsDto = Type.Array(Type.Object({
  extensionId: Type.String({ format: UUID_FORMAT }),
  versionId: Type.String({ format: UUID_FORMAT }),
}, { additionalProperties: false }), { maxItems: 16 });

export const CharacterViewDto = Type.Object({
  characterId: Type.String({ format: UUID_FORMAT }),
  // I6 Task 5 ownership union: standalone views populate ownerId with NULL
  // campaign fields; attached views carry campaign custody (NULL ownerId,
  // campaignId/controllers/generation/return owner) instead of inventing an
  // owner user.
  ownerId: Type.Union([Type.String({ format: UUID_FORMAT }), Type.Null()]),
  campaignId: Type.Union([Type.String({ format: UUID_FORMAT }), Type.Null()]),
  controllers: Type.Array(Type.String({ format: UUID_FORMAT })),
  placementGeneration: Type.Integer({ minimum: 1 }),
  returnOwnerId: Type.Union([Type.String({ format: UUID_FORMAT }), Type.Null()]),
  name: Type.String(),
  systemVersionId: Type.String({ format: UUID_FORMAT }),
  extensions: ExtensionRefsDto,
  entityDefinitionId: Type.String(),
  revision: Type.Integer(),
  lifecycle: Type.Union([Type.Literal("active"), Type.Literal("archived")]),
  archivedAt: Type.Union([Type.String({ format: DATE_TIME_FORMAT }), Type.Null()]),
  createdAt: Type.String({ format: DATE_TIME_FORMAT }),
  updatedAt: Type.String({ format: DATE_TIME_FORMAT }),
  state: RuntimeStateDto,
  derivedValues: RecordDto,
  validations: Type.Array(RuntimeValidationDto),
  projection: ProjectionDto,
  reconciliation: ReconciliationDto,
});

const CharacterSummaryDto = Type.Object({
  characterId: Type.String({ format: UUID_FORMAT }),
  name: Type.String(),
  entityDefinitionId: Type.String(),
  systemVersionId: Type.String({ format: UUID_FORMAT }),
  revision: Type.Integer(),
  lifecycle: Type.Union([Type.Literal("active"), Type.Literal("archived")]),
  updatedAt: Type.String({ format: DATE_TIME_FORMAT }),
});

const CharacterCreationOptionsDto = Type.Object({
  versionId: Type.String({ format: UUID_FORMAT }),
  packageChecksum: Type.String(),
  entities: Type.Array(
    Type.Object({
      id: Type.String({ minLength: 1 }),
      label: Type.String({ minLength: 1 }),
      kind: Type.Union([Type.Literal("playable"), Type.Literal("npc")]),
      presets: Type.Optional(Type.Array(Type.Object({ id: Type.String(), label: Type.String() }), { maxItems: 1000 })),
    }),
  ),
  extensions: Type.Optional(Type.Array(Type.Object({
    extensionId: Type.String({ format: UUID_FORMAT }),
    name: Type.String(),
    versionId: Type.String({ format: UUID_FORMAT }),
    semanticVersion: Type.String(),
  }), { maxItems: 100 })),
});

const CharacterCreationVersionsDto = Type.Object({
  versions: Type.Array(
    Type.Object({
      versionId: Type.String({ format: UUID_FORMAT }),
      systemId: Type.String({ format: UUID_FORMAT }),
      systemName: Type.String({ minLength: 1 }),
      semanticVersion: Type.String({ minLength: 1 }),
      createdAt: Type.String({ format: DATE_TIME_FORMAT }),
    }),
  ),
  nextCursor: Type.Union([Type.String(), Type.Null()]),
});

const DiceDto = DieResultSchema;
const RollBindingDto = Type.Object({
  scope: Type.Union([Type.Literal("fields"), Type.Literal("inputs"), Type.Literal("item"), Type.Literal("aggregates"), Type.Literal("target"), Type.Literal("opposed")]),
  definitionId: Type.String(),
  value: BindingValueSchema,
});
const RollAudienceDto = Type.Union([
  Type.Literal("owner_only"),
  Type.Literal("gm_only"),
  Type.Literal("campaign"),
]);
const RollDto = Type.Object({
  targetCharacterId: Type.Optional(Type.String({ format: "uuid" })),
  respondsTo: Type.Optional(Type.String({ format: "uuid" })),
  push:Type.Optional(PushResultSchema),
  breakdown: RollBreakdownSchema,
  actionId: Type.String(),
  expression: Type.String(),
  dice: Type.Array(DiceDto),
  bindings: Type.Array(RollBindingDto),
  total: Type.Number(),
  outcome: Type.Optional(Type.Object({ id: Type.String(), label: Type.String() })),
  details: Type.Optional(Type.Array(Type.Object({ id: Type.String(), label: Type.String(), value: Type.Number() }), { maxItems: 8 })),
  output: Type.String(),
  audience: RollAudienceDto,
});
const NominalActionResultDto = Type.Object({
  actionId: Type.String(),
  entryId: Type.String(),
  output: Type.String(),
});

const CharacterCommandResultDto = Type.Object({
  character: CharacterViewDto,
  roll: Type.Union([RollDto, Type.Null()]),
  rollId: Type.Optional(Type.String({ format: UUID_FORMAT })),
  nominal: Type.Union([NominalActionResultDto, Type.Null()]),
});

const ActivityEventDto = Type.Object({
  roll: Type.Optional(RollDto),
  id: Type.String(),
  characterRevision: Type.Integer(),
  kind: Type.String(),
  payload: Type.Object({}, { additionalProperties: true }),
  rollId: Type.Union([Type.String(), Type.Null()]),
  requestId: Type.String(),
  occurredAt: Type.String({ format: DATE_TIME_FORMAT }),
});

const CharacterExportDto = Type.Object({
  schemaVersion: Type.Literal("1.0"),
  mediaType: Type.Literal("application/vnd.sweetroll.character+json;version=1"),
  characterId: Type.String({ format: UUID_FORMAT }),
  name: Type.String(),
  entityDefinitionId: Type.String(),
  lifecycle: Type.Union([Type.Literal("active"), Type.Literal("archived")]),
  createdAt: Type.String({ format: DATE_TIME_FORMAT }),
  updatedAt: Type.String({ format: DATE_TIME_FORMAT }),
  systemVersionId: Type.String({ format: UUID_FORMAT }),
  extensions: Type.Optional(ExtensionRefsDto),
  packageChecksum: Type.String(),
  revision: Type.Integer(),
  state: RuntimeStateDto,
});

const CharacterErrorEnvelope = Type.Object({
  error: Type.Object({
    pushReason:Type.Optional(Type.String({maxLength:120})),
    code: Type.String(),
    message: Type.String(),
    latestRevision: Type.Optional(Type.Union([Type.Integer(), Type.Null()])),
    diagnostics: Type.Optional(Type.Array(RuntimeValidationDto)),
    actionDiagnostics: Type.Optional(Type.Array(Type.Object({
      code: Type.Literal("arithmetic_failure"),
      actionId: Type.String(),
      expressionId: Type.String(),
      message: Type.String({ maxLength: 256 }),
    }), { maxItems: 8 })),
    changedDefinitionIds: Type.Optional(Type.Array(Type.String())),
    activityCursor: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    cacheDisposition: Type.Optional(
      Type.Union([Type.Literal("retain"), Type.Literal("replace"), Type.Literal("purge")]),
    ),
  }),
  requestId: Type.String(),
});

const UnauthorizedEnvelope = Type.Object({
  error: Type.Object({
    code: Type.Literal("unauthorized"),
    message: Type.String(),
  }),
  requestId: Type.String(),
});

const ErrorResponses = {
  "400": CharacterErrorEnvelope,
  "401": UnauthorizedEnvelope,
  "404": CharacterErrorEnvelope,
  "409": CharacterErrorEnvelope,
  "422": CharacterErrorEnvelope,
  "500": CharacterErrorEnvelope,
  "503": CharacterErrorEnvelope,
};

// ---------------------------------------------------------------------------
// Request bodies
// ---------------------------------------------------------------------------

const CreateCharacterBody = Type.Object({
  systemVersionId: Type.String({ format: UUID_FORMAT }),
  extensions: Type.Optional(ExtensionRefsDto),
  entityDefinitionId: Type.String({ minLength: 1 }),
  name: Type.String({ minLength: 1 }),
  initialValues: Type.Optional(Type.Object({}, { additionalProperties: true })),
  presetId: Type.Optional(Type.String({ minLength: 1 })),
  idempotencyKey: Type.String({ minLength: 1 }),
});

const ListCharactersQuery = Type.Object({
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  cursor: Type.Optional(Type.String()),
});

const CreationOptionsQuery = Type.Object({
  systemVersionId: Type.String({ format: UUID_FORMAT }),
});

const ListCreationVersionsQuery = Type.Object({
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
  cursor: Type.Optional(Type.String()),
  q: Type.Optional(Type.String({ minLength: 1 })),
  systemId: Type.Optional(Type.String({ format: UUID_FORMAT })),
});

const CharacterIdParams = Type.Object({ characterId: Type.String({ format: UUID_FORMAT }) });
const FieldSetParams = Type.Object({
  characterId: Type.String({ format: UUID_FORMAT }),
  fieldId: Type.String({ minLength: 1 }),
});
const ResourceBumpParams = Type.Object({
  characterId: Type.String({ format: UUID_FORMAT }),
  resourceId: Type.String({ minLength: 1 }),
});
const ExecuteActionParams = Type.Object({
  characterId: Type.String({ format: UUID_FORMAT }),
  actionId: Type.String({ minLength: 1 }),
});
const EntryIdParams = Type.Object({
  characterId: Type.String({ format: UUID_FORMAT }),
  entryId: Type.String({ minLength: 1 }),
});

const SetFieldBody = Type.Object({
  value: Type.Unknown(),
  expectedRevision: Type.Integer(),
  idempotencyKey: Type.String({ minLength: 1 }),
});
const BumpResourceBody = Type.Object({
  direction: Type.Union([Type.Literal("up"), Type.Literal("down")]),
  expectedRevision: Type.Integer(),
  idempotencyKey: Type.String({ minLength: 1 }),
});
const AdjustResourceBody = Type.Object({
  delta: Type.Number(),
  expectedRevision: Type.Integer(),
  idempotencyKey: Type.String({ minLength: 1 }),
});
const SetResourceBody = Type.Object({
  current: Type.Optional(Type.Number()),
  max: Type.Optional(Type.Number()),
  expectedRevision: Type.Integer(),
  idempotencyKey: Type.String({ minLength: 1 }),
});
const PushParams=Type.Object({characterId:Type.String({format:"uuid"}),rollId:Type.String({format:"uuid"})},{additionalProperties:false});
const PushBody=Type.Object({expectedRevision:Type.Integer({minimum:1}),idempotencyKey:Type.String({minLength:1,maxLength:200})},{additionalProperties:false});
const PushOptionsDto=Type.Object({canPush:Type.Boolean(),reason:Type.Union([Type.String({maxLength:120}),Type.Null()]),eligibleDiceIds:Type.Array(Type.String({maxLength:256}),{maxItems:100}),revision:Type.Integer({minimum:1}),nextAttempt:Type.Integer({minimum:1,maximum:11}),maxAttempts:Type.Integer({minimum:1,maximum:10})});
const physicalId = Type.String({format:"uuid"});
const physicalKey = Type.String({minLength:1,maxLength:200});
const physicalRevision = Type.Integer({minimum:1});
const strict = {additionalProperties:false} as const;
const physicalPrepareBody = Type.Union([
  Type.Object({ kind:Type.Literal("executeAction"), actionId:Type.String({minLength:1}),
    inputs:Type.Object({}, {additionalProperties:true}), expectedRevision:physicalRevision, idempotencyKey:physicalKey,
    entryId:Type.Optional(Type.String({minLength:1})), audience:Type.Optional(RollAudienceDto),
    targetCharacterId:Type.Optional(physicalId), respondsTo:Type.Optional(physicalId) }, strict),
  Type.Object({kind:Type.Literal("pushRoll"), parentRollId:physicalId, expectedRevision:physicalRevision,
    idempotencyKey:physicalKey}, strict),
]);
const xyz = {x:Type.Number(), y:Type.Number(), z:Type.Number()};
const physicalSettlementBody = Type.Object({
  tick:Type.Integer({minimum:1,maximum:3600}),
  dice:Type.Array(Type.Object({id:Type.String({minLength:1,maxLength:256}), value:Type.Integer({minimum:1,maximum:20}),
    position:Type.Object(xyz,strict), orientation:Type.Object({...xyz,w:Type.Number()},strict)},strict),{minItems:1,maxItems:100}),
},strict);
const physicalLaunchDto = Type.Object({
  version: Type.Literal("rapier-v2"), seed: Type.Integer({minimum:0,maximum:4294967295}), startsAt: Type.String({format:"date-time"}),
  bodies: Type.Array(Type.Object({position:Type.Object(xyz),orientation:Type.Object({...xyz,w:Type.Number()}),
    linearVelocity:Type.Object(xyz),angularVelocity:Type.Object(xyz)}),{minItems:1,maxItems:100}),
});
const physicalAttemptDto = Type.Object({launch:physicalLaunchDto,color:Type.String({pattern:"^#[0-9A-Fa-f]{6}$"}),attemptId:physicalId,expiresAt:Type.String({format:"date-time"}),
  audience:RollAudienceDto,dice:Type.Array(Type.Object({id:Type.String(),groupId:Type.String(),sides:Type.Integer()}))});
const ExecuteActionBody = Type.Object({
  targetCharacterId: Type.Optional(Type.String({ format: "uuid" })),
  respondsTo: Type.Optional(Type.String({ format: "uuid" })),
  // Outcomes and randomness belong to the server; never admit replacement
  // dice/group/calculation data, even when another JSON field is tolerated.
  push:Type.Optional(Type.Never()),pushContext:Type.Optional(Type.Never()),pushPolicy:Type.Optional(Type.Never()),
  dice: Type.Optional(Type.Never()), total: Type.Optional(Type.Never()),
  breakdown: Type.Optional(Type.Never()), groups: Type.Optional(Type.Never()), seed: Type.Optional(Type.Never()),
  inputs: Type.Optional(Type.Object({}, { additionalProperties: true })),
  // I6 Task 8: optional requested roll audience. Unknown values fail schema
  // validation (400) and never fall back to a wider audience. Standalone
  // sheets still accept only `owner_only`.
  audience: Type.Optional(RollAudienceDto),
  // Task 7: template-granted actions execute against the named character
  // entry (Task 5 command wiring). Absent = entity action (unchanged path).
  entryId: Type.Optional(Type.String({ minLength: 1 })),
  expectedRevision: Type.Integer(),
  idempotencyKey: Type.String({ minLength: 1 }),
});
// Task 7: entry write bodies mirror the sibling command shapes
// (expectedRevision + idempotencyKey discipline).
const CharacterEntryBody = Type.Object({
  source:Type.Optional(EntrySourceSchema),
  entryId: Type.String({ format: UUID_FORMAT }),
  slotId: Type.String({ minLength: 1 }),
  templateId: Type.Union([Type.String({ minLength: 1 }), Type.Null()]),
  extensionId: Type.Optional(Type.String({ format: UUID_FORMAT })),
  values: Type.Object({}, { additionalProperties: true }),
  quantity: Type.Optional(Type.Integer({ minimum: 1 })),
},{additionalProperties:false});
const AddEntryBody = Type.Object({
  entry: CharacterEntryBody,
  expectedRevision: Type.Integer(),
  idempotencyKey: Type.String({ minLength: 1 }),
});
const RemoveEntryBody = Type.Object({
  expectedRevision: Type.Integer(),
  idempotencyKey: Type.String({ minLength: 1 }),
});
const UpdateEntryBody = Type.Object({
  values: Type.Object({}, { additionalProperties: true }),
  quantity: Type.Optional(Type.Integer({ minimum: 1 })),
  expectedRevision: Type.Integer(),
  idempotencyKey: Type.String({ minLength: 1 }),
});
const EntryGrantedActionInputDto = Type.Object({
  id: Type.String(),
  label: Type.String(),
  valueType: Type.Union([
    Type.Literal("integer"),
    Type.Literal("decimal"),
    Type.Literal("boolean"),
    Type.Literal("text"),
  ]),
  required: Type.Boolean(),
  default: RuntimeScalarDto,
});
const EntryTemplateDto = Type.Object({
  source:Type.Optional(EntrySourceSchema),
  extensionId: Type.Optional(Type.String({ format: UUID_FORMAT })),
  extensionName: Type.Optional(Type.String()),
  defaultQuantity:Type.Optional(Type.Integer()),
  id: Type.String(),
  label: Type.String(),
  kind: TemplateKindDto,
  fields: Type.Array(FieldV1Schema),
  grantedActions: Type.Array(Type.Object({
    id: Type.String(),
    label: Type.String(),
    actionKind: Type.Union([Type.Literal("roll"), Type.Literal("resourceBump")]),
    target: Type.Optional(Type.Object({ entityId: Type.String(), otherEntityIds: Type.Optional(Type.Array(Type.String(), { maxItems: 8 })), optional: Type.Optional(Type.Literal(true)) })),
    respondsTo: Type.Optional(Type.Literal(true)),
    inputs: Type.Array(EntryGrantedActionInputDto),
  })),
});
const ManageCharacterBody = Type.Union([
  Type.Object({
    command: Type.Literal("rename"),
    name: Type.String({ minLength: 1 }),
    expectedRevision: Type.Integer(),
    idempotencyKey: Type.String({ minLength: 1 }),
  }),
  Type.Object({
    command: Type.Literal("archive"),
    expectedRevision: Type.Integer(),
    idempotencyKey: Type.String({ minLength: 1 }),
  }),
  Type.Object({
    command: Type.Literal("recover"),
    expectedRevision: Type.Integer(),
    idempotencyKey: Type.String({ minLength: 1 }),
  }),
]);
const TransferOwnershipBody = Type.Object({
  toUserId: Type.String({ format: UUID_FORMAT }),
  expectedRevision: Type.Integer(),
  idempotencyKey: Type.String({ minLength: 1 }),
});
// Design 6.7: system version upgrade and revert.
export const VersionChoiceDto = Type.Object({
  versionId: Type.String({ format: UUID_FORMAT }),
  systemId: Type.String({ format: UUID_FORMAT }),
  semanticVersion: Type.String(),
  releaseNotes: Type.String(),
  createdAt: Type.String({ format: DATE_TIME_FORMAT }),
});
// Design 6.8 (extensions plan E5): compositions are a base version plus extensions.
export const CompositionDto = Type.Object(
  {
    systemVersionId: Type.String({ format: UUID_FORMAT }),
    extensions: Type.Array(
      Type.Object(
        { extensionId: Type.String({ format: UUID_FORMAT }), versionId: Type.String({ format: UUID_FORMAT }) },
        { additionalProperties: false },
      ),
      { maxItems: 16 },
    ),
  },
  { additionalProperties: false },
);
export const ExtensionChoiceDto = Type.Object({
  extensionId: Type.String({ format: UUID_FORMAT }),
  name: Type.String(),
  version: VersionChoiceDto,
  upgrades: Type.Array(VersionChoiceDto),
});
export const CompositionDescriptionDto = Type.Object({
  systemVersion: VersionChoiceDto,
  extensions: Type.Array(ExtensionChoiceDto),
});
export const CompositionOptionsDto = Type.Object({
  current: CompositionDescriptionDto,
  revertTo: Type.Union([CompositionDescriptionDto, Type.Null()]),
  systemUpgrades: Type.Array(VersionChoiceDto),
  available: Type.Array(ExtensionChoiceDto),
});
export const CompositionChangeDto = Type.Union([
  Type.Object({ kind: Type.Literal("revert") }),
  Type.Object({ kind: Type.Literal("system_upgrade"), fromVersionId: Type.String(), toVersionId: Type.String() }),
  Type.Object({ kind: Type.Literal("extension_add"), extensionId: Type.String(), versionId: Type.String() }),
  Type.Object({ kind: Type.Literal("extension_remove"), extensionId: Type.String(), versionId: Type.String() }),
  Type.Object({
    kind: Type.Literal("extension_upgrade"),
    extensionId: Type.String(),
    fromVersionId: Type.String(),
    toVersionId: Type.String(),
  }),
]);
export const CompositionCheckBody = Type.Object({ target: CompositionDto }, { additionalProperties: false });
export const ChangeCompositionBody = Type.Object(
  {
    target: CompositionDto,
    expectedRevision: Type.Integer({ minimum: 1 }),
    idempotencyKey: Type.String({ minLength: 1, maxLength: 200 }),
  },
  { additionalProperties: false },
);

type CompositionOptionsValue = import("../../systems/composition-change.js").CompositionOptions;
type ExtensionChoiceValue = import("../../systems/extensions.js").ExtensionChoice;

export function toVersionChoiceDto(choice: VersionChoice) {
  return { ...choice, createdAt: choice.createdAt.toISOString() };
}

export function toCompositionOptionsDto(options: CompositionOptionsValue) {
  const extension = (choice: ExtensionChoiceValue) => ({
    ...choice,
    version: toVersionChoiceDto(choice.version),
    upgrades: choice.upgrades.map(toVersionChoiceDto),
  });
  const description = (value: CompositionOptionsValue["current"]) => ({
    systemVersion: toVersionChoiceDto(value.systemVersion),
    extensions: value.extensions.map(extension),
  });
  return {
    current: description(options.current),
    revertTo: options.revertTo === null ? null : description(options.revertTo),
    systemUpgrades: options.systemUpgrades.map(toVersionChoiceDto),
    available: options.available.map(extension),
  };
}
export const VersionChangeDirectionDto = Type.Union([Type.Literal("upgrade"), Type.Literal("revert")]);
export const VersionChangeReportDto = Type.Object({
  ok: Type.Boolean(),
  direction: VersionChangeDirectionDto,
  fromVersionId: Type.String(),
  toVersionId: Type.String(),
  packageFindings: Type.Array(Type.Object({
    code: Type.String(),
    path: Type.String(),
    message: Type.String(),
    affectsCharacter: Type.Boolean(),
  })),
  blockers: Type.Array(Type.Object({
    code: Type.String(),
    message: Type.String(),
    definitionId: Type.Optional(Type.String()),
    entryId: Type.Optional(Type.String()),
  })),
  addedFields: Type.Array(Type.String()),
  droppedFields: Type.Array(Type.String()),
  changedEntries: Type.Array(Type.Object({
    entryId: Type.String(),
    templateId: Type.String(),
    updatedFields: Type.Array(Type.String()),
    keptFields: Type.Array(Type.String()),
    addedFields: Type.Array(Type.String()),
    droppedFields: Type.Array(Type.String()),
    imageUpdated: Type.Boolean(),
  })),
  validations: Type.Array(RuntimeValidationDto),
});
export const CharacterVersionCheckDto = Type.Object({
  revision: Type.Integer(),
  direction: VersionChangeDirectionDto,
  change: CompositionChangeDto,
  report: VersionChangeReportDto,
});
const DuplicateCharacterBody = Type.Object({
  idempotencyKey: Type.String({ minLength: 1 }),
});

type HttpMethod = "get" | "post" | "put" | "patch" | "delete";
export type RouteResponse = TSchema | { schema: TSchema; mediaType?: string };
type RouteSchema = {
  body?: TSchema;
  params?: TSchema;
  querystring?: TSchema;
  response?: Record<string, RouteResponse>;
};
export type CharactersRouteDefinition = {
  method: HttpMethod;
  path: string;
  operationId: string;
  schema: RouteSchema;
};

export const charactersRouteDefinitions: readonly CharactersRouteDefinition[] = [
  ...characterImageRoutes,
  ...characterEntryImageRoutes,
  {
    method: "post",
    path: "/characters",
    operationId: "post_characters",
    schema: {
      body: CreateCharacterBody,
      response: {
        "201": Type.Object({ character: CharacterViewDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "get",
    path: "/characters",
    operationId: "get_characters",
    schema: {
      querystring: ListCharactersQuery,
      response: {
        "200": Type.Object({
          characters: Type.Array(CharacterSummaryDto),
          nextCursor: Type.Union([Type.String(), Type.Null()]),
          requestId: Type.String(),
        }),
        "400": CharacterErrorEnvelope,
        "401": UnauthorizedEnvelope,
        "500": CharacterErrorEnvelope,
        "503": CharacterErrorEnvelope,
      },
    },
  },
  {
    method: "get",
    path: "/characters/creation-options",
    operationId: "get_characters_creation_options",
    schema: {
      querystring: CreationOptionsQuery,
      response: {
        "200": Type.Object({ data: CharacterCreationOptionsDto, requestId: Type.String() }),
        "400": CharacterErrorEnvelope,
        "401": UnauthorizedEnvelope,
        "404": CharacterErrorEnvelope,
        "422": CharacterErrorEnvelope,
        "500": CharacterErrorEnvelope,
        "503": CharacterErrorEnvelope,
      },
    },
  },
  {
    method: "get",
    path: "/characters/creation-versions",
    operationId: "get_characters_creation_versions",
    schema: {
      querystring: ListCreationVersionsQuery,
      response: {
        "200": Type.Object({ data: CharacterCreationVersionsDto, requestId: Type.String() }),
        "400": CharacterErrorEnvelope,
        "401": UnauthorizedEnvelope,
        "500": CharacterErrorEnvelope,
        "503": CharacterErrorEnvelope,
      },
    },
  },
  {
    method: "get",
    path: "/characters/:characterId",
    operationId: "get_characters_characterId",
    schema: {
      params: CharacterIdParams,
      response: {
        "200": Type.Object({ character: CharacterViewDto, requestId: Type.String() }),
        "401": UnauthorizedEnvelope,
        "404": CharacterErrorEnvelope,
        "500": CharacterErrorEnvelope,
        "503": CharacterErrorEnvelope,
      },
    },
  },
  {
    method: "post",
    path: "/characters/:characterId/fields/:fieldId/set",
    operationId: "post_characters_characterId_fields_fieldId_set",
    schema: {
      params: FieldSetParams,
      body: SetFieldBody,
      response: {
        "200": Type.Object({ result: CharacterCommandResultDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "post",
    path: "/characters/:characterId/resources/:resourceId/bump",
    operationId: "post_characters_characterId_resources_resourceId_bump",
    schema: {
      params: ResourceBumpParams,
      body: BumpResourceBody,
      response: {
        "200": Type.Object({ result: CharacterCommandResultDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "post",
    path: "/characters/:characterId/resources/:resourceId/adjust",
    operationId: "post_characters_characterId_resources_resourceId_adjust",
    schema: {
      params: ResourceBumpParams,
      body: AdjustResourceBody,
      response: {
        "200": Type.Object({ result: CharacterCommandResultDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "post",
    path: "/characters/:characterId/resources/:resourceId/apply-roll",
    operationId: "post_characters_characterId_resources_resourceId_apply_roll",
    schema: {
      params: ResourceBumpParams,
      body: Type.Object({
        rollId: Type.String({ format: UUID_FORMAT }),
        direction: Type.Union([Type.Literal("subtract"), Type.Literal("add")]),
        expectedRevision: Type.Integer({ minimum: 1 }),
        idempotencyKey: Type.String({ minLength: 1 }),
      }),
      response: {
        "200": Type.Object({ result: CharacterCommandResultDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "post",
    path: "/characters/:characterId/resources/:resourceId/set",
    operationId: "post_characters_characterId_resources_resourceId_set",
    schema: {
      params: ResourceBumpParams,
      body: SetResourceBody,
      response: {
        "200": Type.Object({ result: CharacterCommandResultDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "get",
    path: "/characters/:characterId/applicable-rolls",
    operationId: "get_characters_characterId_applicable_rolls",
    schema: {
      params: Type.Object({ characterId: Type.String({ format: UUID_FORMAT }) }),
      response: { "200": Type.Object({ rolls: ApplicableRollsSchema, requestId: Type.String() }), ...ErrorResponses },
    },
  },
  {
    method: "get",
    path: "/characters/:characterId/reference-data",
    operationId: "get_characters_characterId_reference_data",
    schema: {
      params: Type.Object({ characterId: Type.String({ format: UUID_FORMAT }) }),
      response: { "200": Type.Object({ datasets: ReferenceDataListSchema, requestId: Type.String() }), ...ErrorResponses },
    },
  },
  {
    method: "get",
    path: "/characters/:characterId/reference-data/:datasetId",
    operationId: "get_characters_characterId_reference_data_datasetId",
    schema: {
      params: Type.Object({ characterId: Type.String({ format: UUID_FORMAT }), datasetId: Type.String({ minLength: 1, maxLength: 64 }) }),
      response: { "200": Type.Object({ dataset: ReferenceDatasetSchema, requestId: Type.String() }), ...ErrorResponses },
    },
  },
  {
    method: "get",
    path: "/characters/:characterId/decks",
    operationId: "get_characters_characterId_decks",
    schema: {
      params: Type.Object({ characterId: Type.String({ format: UUID_FORMAT }) }),
      response: { "200": Type.Object({ decks: CharacterDecksSchema, requestId: Type.String() }), ...ErrorResponses },
    },
  },
  {method:"get",path:"/characters/:characterId/actions/:actionId/roll-options",operationId:"get_character_roll_options",schema:{
    params: Type.Object({ characterId: Type.String({ format: UUID_FORMAT }), actionId: Type.String() }),
    querystring: RollOptionsQuery,
    response: { "200": RollOptionsSchema, ...ErrorResponses },
  }},
  {method:"post",path:"/characters/:characterId/physical-rolls",operationId:"prepare_character_physical_roll",
    schema:{params:CharacterIdParams,body:physicalPrepareBody,
      response:{"200":Type.Object({attempt:Type.Union([physicalAttemptDto,Type.Null()]),serverTime:Type.String({format:"date-time"}),requestId:Type.String()}),...ErrorResponses}}},
  {method:"post",path:"/characters/:characterId/physical-rolls/:attemptId/complete",operationId:"complete_character_physical_roll",
    schema:{params:Type.Object({characterId:physicalId,attemptId:physicalId}),body:physicalSettlementBody,
      response:{"200":Type.Object({result:CharacterCommandResultDto,requestId:Type.String()}),...ErrorResponses}}},
  {method:"get",path:"/characters/:characterId/rolls/:rollId",operationId:"get_characters_characterId_rolls_rollId",schema:{params:PushParams,response:{"200":Type.Object({roll:RollDto,requestId:Type.String()}),...ErrorResponses}}},
  {method:"get",path:"/characters/:characterId/rolls/:rollId/push-options",operationId:"get_characters_characterId_rolls_rollId_push_options",schema:{params:PushParams,response:{"200":Type.Object({options:PushOptionsDto,requestId:Type.String()}),...ErrorResponses}}},
  {method:"post",path:"/characters/:characterId/rolls/:rollId/push",operationId:"post_characters_characterId_rolls_rollId_push",schema:{params:PushParams,body:PushBody,response:{"200":Type.Object({result:CharacterCommandResultDto,requestId:Type.String()}),...ErrorResponses}}},
  {
    method: "post",
    path: "/characters/:characterId/actions/:actionId",
    operationId: "post_characters_characterId_actions_actionId",
    schema: {
      params: ExecuteActionParams,
      body: ExecuteActionBody,
      response: {
        "200": Type.Object({ result: CharacterCommandResultDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "post",
    path: "/characters/:characterId/entries",
    operationId: "post_characters_characterId_entries",
    schema: {
      params: CharacterIdParams,
      body: AddEntryBody,
      response: {
        "200": Type.Object({ result: CharacterCommandResultDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "delete",
    path: "/characters/:characterId/entries/:entryId",
    operationId: "delete_characters_characterId_entries_entryId",
    schema: {
      params: EntryIdParams,
      body: RemoveEntryBody,
      response: {
        "200": Type.Object({ result: CharacterCommandResultDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "patch",
    path: "/characters/:characterId/entries/:entryId",
    operationId: "patch_characters_characterId_entries_entryId",
    schema: {
      params: EntryIdParams,
      body: UpdateEntryBody,
      response: {
        "200": Type.Object({ result: CharacterCommandResultDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "get",
    path: "/characters/:characterId/templates",
    operationId: "get_characters_characterId_templates",
    schema: {
      params: CharacterIdParams,
      response: {
        "200": Type.Object({
          templates: Type.Array(EntryTemplateDto),
          requestId: Type.String(),
        }),
        "400": CharacterErrorEnvelope,
        "401": UnauthorizedEnvelope,
        "404": CharacterErrorEnvelope,
        "500": CharacterErrorEnvelope,
        "503": CharacterErrorEnvelope,
      },
    },
  },
  {
    method: "patch",
    path: "/characters/:characterId",
    operationId: "patch_characters_characterId",
    schema: {
      params: CharacterIdParams,
      body: ManageCharacterBody,
      response: {
        "200": Type.Object({ result: CharacterCommandResultDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "post",
    path: "/characters/:characterId/ownership-transfer",
    operationId: "post_characters_characterId_ownership_transfer",
    schema: {
      params: CharacterIdParams,
      body: TransferOwnershipBody,
      response: {
        "200": Type.Object({ result: CharacterCommandResultDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "get",
    path: "/characters/:characterId/composition-options",
    operationId: "get_characters_characterId_composition_options",
    schema: {
      params: CharacterIdParams,
      response: {
        "200": Type.Object({ options: CompositionOptionsDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "post",
    path: "/characters/:characterId/composition-check",
    operationId: "post_characters_characterId_composition_check",
    schema: {
      params: CharacterIdParams,
      body: CompositionCheckBody,
      response: {
        "200": Type.Object({ check: CharacterVersionCheckDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "post",
    path: "/characters/:characterId/composition",
    operationId: "post_characters_characterId_composition",
    schema: {
      params: CharacterIdParams,
      body: ChangeCompositionBody,
      response: {
        "200": Type.Object({ result: CharacterCommandResultDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "post",
    path: "/characters/:characterId/duplicate",
    operationId: "post_characters_characterId_duplicate",
    schema: {
      params: CharacterIdParams,
      body: DuplicateCharacterBody,
      response: {
        "201": Type.Object({ character: CharacterViewDto, requestId: Type.String() }),
        ...ErrorResponses,
      },
    },
  },
  {
    method: "get",
    path: "/characters/:characterId/activity",
    operationId: "get_characters_characterId_activity",
    schema: {
      params: CharacterIdParams,
      querystring: ListCharactersQuery,
      response: {
        "200": Type.Object({
          events: Type.Array(ActivityEventDto),
          nextCursor: Type.Union([Type.String(), Type.Null()]),
          requestId: Type.String(),
        }),
        "400": CharacterErrorEnvelope,
        "401": UnauthorizedEnvelope,
        "404": CharacterErrorEnvelope,
        "500": CharacterErrorEnvelope,
        "503": CharacterErrorEnvelope,
      },
    },
  },
  {
    method: "post",
    path: "/characters/:characterId/exports",
    operationId: "post_characters_characterId_exports",
    schema: {
      params: CharacterIdParams,
      response: {
        "200": { schema: CharacterExportDto, mediaType: "application/vnd.sweetroll.character+json;version=1" },
        "401": UnauthorizedEnvelope,
        "404": CharacterErrorEnvelope,
        "500": CharacterErrorEnvelope,
        "503": CharacterErrorEnvelope,
      },
    },
  },
];

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

function toFastifyResponses(response: Record<string, RouteResponse> | undefined): Record<string, TSchema> | undefined {
  if (response === undefined) return undefined;
  const out: Record<string, TSchema> = {};
  for (const [status, value] of Object.entries(response)) {
    out[status] = "schema" in value ? value.schema : value;
  }
  return out;
}

/**
 * I6 Task 9: shared CharacterView wire serializer (Date -> ISO string) so
 * the Campaigns placement adapter reuses the exact standalone shape.
 */
export function toCharacterViewDto(view: CharacterView): unknown {
  return {
    ...view,
    archivedAt: view.archivedAt === null ? null : view.archivedAt.toISOString(),
    createdAt: view.createdAt.toISOString(),
    updatedAt: view.updatedAt.toISOString(),
  };
}

export const buildCharactersRoutes: (input: BuildCharactersRoutesInput) => FastifyPluginCallback =
  ({ characters }) =>
  async (app) => {
    app.addHook("onSend", async (request, reply) => {
      reply.header("x-request-id", request.id);
    });

    app.addHook("preHandler", async (request, reply) => {
      if (request.auth.state !== "authenticated") {
        return reply.code(401).send({
          error: { code: "unauthorized", message: "Authentication is required." },
          requestId: request.id,
        });
      }
    });

    app.setErrorHandler((error: unknown, request, reply) => {
      const requestId = request.id;
      const err = error as { validation?: unknown; message?: string; statusCode?: number };
      if (err.validation !== undefined) {
        const message = err.message || "The request is invalid.";
        void reply.code(400).send({
          error: { code: "bad_request", message },
          requestId,
        });
        return;
      }
      const status = err.statusCode ?? 500;
      if (status >= 500) request.log.error({ err: error, requestId }, "request failed");
      const code = status === 401 ? "unauthorized" : "internal";
      void reply.code(status).send({
        error: {
          code,
          message: status >= 500 ? "An internal error occurred." : err.message ?? "",
        },
        requestId,
      });
    });

    const ctxOf = (request: FastifyRequest) => ({
      actorId: request.auth.state === "authenticated" ? request.auth.actorId : "",
      requestId: request.id,
    });

    const sendError = (reply: FastifyReply, error: CharacterError, requestId: string) => {
      // The wire contract requires purge on EVERY inaccessible-character response. The
      // module's legacy play-path (open/apply/create) misses the flag, so the adapter
      // normalizes bare not_found errors to the purge shape here.
      const normalized =
        error.code === "not_found" && error.cacheDisposition === undefined
          ? { ...error, cacheDisposition: "purge" as const }
          : error;
      return reply.code(STATUS_BY_CODE[normalized.code]).send({
        error: {
          code: normalized.code,
          message: normalized.message,
          ...(normalized.pushReason?{pushReason:normalized.pushReason}:{}),
          ...(normalized.latestRevision === undefined ? {} : { latestRevision: normalized.latestRevision }),
          ...(normalized.diagnostics === undefined ? {} : { diagnostics: normalized.diagnostics }),
          ...(normalized.actionDiagnostics === undefined ? {} : { actionDiagnostics: normalized.actionDiagnostics }),
          ...(normalized.changedDefinitionIds === undefined
            ? {}
            : { changedDefinitionIds: normalized.changedDefinitionIds }),
          ...(normalized.activityCursor === undefined ? {} : { activityCursor: normalized.activityCursor }),
          ...(normalized.cacheDisposition === undefined
            ? {}
            : { cacheDisposition: normalized.cacheDisposition }),
        },
        requestId,
      });
    };

    const setReadHeaders = (
      reply: FastifyReply,
      revision: number,
      packageChecksum: string,
      projectionVersion: string,
    ) => {
      reply.header("cache-control", "private");
      reply.header("etag", `"${revision}-${packageChecksum}-${projectionVersion}"`);
      reply.header("x-resource-revision", String(revision));
    };

    const toCharacterDto = (view: CharacterView): unknown => toCharacterViewDto(view);

    const toCommandResultDto = (result: CharacterCommandResult): unknown => ({
      character: toCharacterDto(result.character),
      roll: result.roll,
      ...(result.rollId ? { rollId: result.rollId } : {}),
      nominal: result.nominal ?? null,
    });

    const toActivityEventDto = (event: CharacterActivityEvent): unknown => ({
      ...event,
      occurredAt: event.occurredAt.toISOString(),
    });

    type Handler = (request: FastifyRequest, reply: FastifyReply) => Promise<unknown> | unknown;
    const handlers: Record<string, Handler> = {
      ...characterImageHandlers(characters),
      ...characterEntryImageHandlers(characters),
      post_characters: async (request, reply) => {
        const body = request.body as {
          systemVersionId: string;
          extensions?: Array<{ extensionId: string; versionId: string }>;
          entityDefinitionId: string;
          name: string;
          initialValues?: Record<string, unknown>;
          presetId?: string;
          idempotencyKey: string;
        };
        const result = await characters.create(ctxOf(request), {
          ...(body.presetId === undefined ? {} : { presetId: body.presetId }),
          systemVersionId: body.systemVersionId,
          ...(body.extensions === undefined ? {} : { extensions: body.extensions }),
          entityDefinitionId: body.entityDefinitionId,
          name: body.name,
          ...(body.initialValues === undefined ? {} : { initialValues: body.initialValues }),
          idempotencyKey: body.idempotencyKey,
        });
        if (!result.ok) return sendError(reply, result.error, request.id);
        return reply.code(201).send({ character: toCharacterDto(result.value), requestId: request.id });
      },

      get_characters: async (request, reply) => {
        const query = request.query as { limit?: string; cursor?: string } | undefined;
        const rawLimit = query?.limit;
        const limit = rawLimit === undefined ? 20 : Number(rawLimit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
          return sendError(reply, badRequest("limit must be an integer from 1 through 100."), request.id);
        }
        const result = await characters.list(ctxOf(request), { limit, cursor: query?.cursor ?? null });
        if (!result.ok) return sendError(reply, result.error, request.id);
        reply.header("cache-control", "private");
        return {
          characters: result.value.characters,
          nextCursor: result.value.nextCursor,
          requestId: request.id,
        };
      },

      get_characters_creation_options: async (request, reply) => {
        const query = request.query as { systemVersionId: string };
        const result = await characters.creationOptions(ctxOf(request), {
          systemVersionId: query.systemVersionId,
        });
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { data: result.value, requestId: request.id };
      },

      get_characters_creation_versions: async (request, reply) => {
        const query = request.query as
          | { limit?: string | number; cursor?: string; q?: string; systemId?: string }
          | undefined;
        const rawLimit = query?.limit;
        const limit = rawLimit === undefined ? 20 : Number(rawLimit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
          return sendError(reply, badRequest("limit must be an integer from 1 through 100."), request.id);
        }
        const result = await characters.listCreationVersions(ctxOf(request), {
          limit,
          cursor: query?.cursor ?? null,
          q: query?.q ?? null,
          systemId: query?.systemId ?? null,
        });
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { data: result.value, requestId: request.id };
      },

      get_characters_characterId: async (request, reply) => {
        const params = request.params as { characterId: string };
        const result = await characters.open(ctxOf(request), params.characterId);
        if (!result.ok) return sendError(reply, result.error, request.id);
        const view = result.value;
        setReadHeaders(
          reply,
          view.reconciliation.revision,
          view.reconciliation.packageChecksum,
          view.reconciliation.projectionVersion,
        );
        return { character: toCharacterDto(view), requestId: request.id };
      },

      post_characters_characterId_fields_fieldId_set: async (request, reply) => {
        const params = request.params as { characterId: string; fieldId: string };
        const body = request.body as { value: unknown; expectedRevision: number; idempotencyKey: string };
        const command: CharacterCommand = {
          kind: "setField",
          characterId: params.characterId,
          fieldId: params.fieldId,
          value: body.value,
          expectedRevision: body.expectedRevision,
          idempotencyKey: body.idempotencyKey,
        };
        const result = await characters.apply(ctxOf(request), command);
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { result: toCommandResultDto(result.value), requestId: request.id };
      },

      post_characters_characterId_resources_resourceId_bump: async (request, reply) => {
        const params = request.params as { characterId: string; resourceId: string };
        const body = request.body as {
          direction: "up" | "down";
          expectedRevision: number;
          idempotencyKey: string;
        };
        const command: CharacterCommand = {
          kind: "bumpResource",
          characterId: params.characterId,
          resourceId: params.resourceId,
          direction: body.direction,
          expectedRevision: body.expectedRevision,
          idempotencyKey: body.idempotencyKey,
        };
        const result = await characters.apply(ctxOf(request), command);
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { result: toCommandResultDto(result.value), requestId: request.id };
      },

      post_characters_characterId_resources_resourceId_apply_roll: async (request, reply) => {
        const params = request.params as { characterId: string; resourceId: string };
        const body = request.body as { rollId: string; direction: "subtract" | "add"; expectedRevision: number; idempotencyKey: string };
        const result = await characters.apply(ctxOf(request), {
          kind: "applyRoll", characterId: params.characterId, resourceId: params.resourceId,
          rollId: body.rollId, direction: body.direction, expectedRevision: body.expectedRevision, idempotencyKey: body.idempotencyKey,
        });
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { result: toCommandResultDto(result.value), requestId: request.id };
      },

      post_characters_characterId_resources_resourceId_adjust: async (request, reply) => {
        const params = request.params as { characterId: string; resourceId: string };
        const body = request.body as { delta: number; expectedRevision: number; idempotencyKey: string };
        const result = await characters.apply(ctxOf(request), {
          kind: "adjustResource",
          characterId: params.characterId,
          resourceId: params.resourceId,
          delta: body.delta,
          expectedRevision: body.expectedRevision,
          idempotencyKey: body.idempotencyKey,
        });
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { result: toCommandResultDto(result.value), requestId: request.id };
      },

      post_characters_characterId_resources_resourceId_set: async (request, reply) => {
        const params = request.params as { characterId: string; resourceId: string };
        const body = request.body as { current?: number; max?: number; expectedRevision: number; idempotencyKey: string };
        const result = await characters.apply(ctxOf(request), {
          kind: "setResource",
          characterId: params.characterId,
          resourceId: params.resourceId,
          ...(body.current === undefined ? {} : { current: body.current }),
          ...(body.max === undefined ? {} : { max: body.max }),
          expectedRevision: body.expectedRevision,
          idempotencyKey: body.idempotencyKey,
        });
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { result: toCommandResultDto(result.value), requestId: request.id };
      },

      get_characters_characterId_applicable_rolls: async (request, reply) => {
        const result = await characters.listApplicableRolls(ctxOf(request), request.params as { characterId: string });
        if (!result.ok) return sendError(reply, result.error, request.id);
        reply.header("cache-control", "no-store");
        return { rolls: result.value, requestId: request.id };
      },

      get_characters_characterId_reference_data: async (request, reply) => {
        const result = await characters.readReferenceData(ctxOf(request), request.params as { characterId: string });
        if (!result.ok) return sendError(reply, result.error, request.id);
        reply.header("cache-control", "private, no-store");
        return { ...result.value, requestId: request.id };
      },

      get_characters_characterId_reference_data_datasetId: async (request, reply) => {
        const result = await characters.readReferenceData(ctxOf(request), request.params as { characterId: string; datasetId: string });
        if (!result.ok) return sendError(reply, result.error, request.id);
        reply.header("cache-control", "private, no-store");
        return { ...result.value, requestId: request.id };
      },

      get_characters_characterId_decks: async (request, reply) => {
        const result = await characters.listDecks(ctxOf(request), request.params as { characterId: string });
        if (!result.ok) return sendError(reply, result.error, request.id);
        reply.header("cache-control", "no-store");
        return { decks: result.value, requestId: request.id };
      },

      get_character_roll_options: async (request, reply) => {
        const params = request.params as { characterId: string; actionId: string };
        const query = request.query as { entryId?: string };
        const result = await characters.rollOptions(ctxOf(request), { ...params, ...query });
        if (!result.ok) return sendError(reply, result.error, request.id);
        reply.header("cache-control", "no-store");
        return result.value;
      },
      prepare_character_physical_roll: async (request, reply) => {
        if (!characters.physicalRolls) return sendError(reply, {code:"not_found",message:"Physical dice are disabled."}, request.id);
        const {characterId} = request.params as {characterId:string};
        const command = {...request.body as PhysicalCommand, characterId};
        const result = await characters.physicalRolls.prepare(ctxOf(request), command);
        if (!result.ok) return sendError(reply,result.error,request.id);
        return {attempt:result.value,serverTime:new Date().toISOString(),requestId:request.id};
      },
      complete_character_physical_roll: async (request, reply) => {
        if (!characters.physicalRolls) return sendError(reply, {code:"not_found",message:"Physical dice are disabled."}, request.id);
        const {characterId,attemptId} = request.params as {characterId:string;attemptId:string};
        const result = await characters.physicalRolls.complete(ctxOf(request), characterId, attemptId, request.body as Settlement);
        if (!result.ok) return sendError(reply,result.error,request.id);
        return {result:toCommandResultDto(result.value),requestId:request.id};
      },
      get_characters_characterId_rolls_rollId:async(request,reply)=>{
        const result=await characters.readRoll(ctxOf(request),request.params as {characterId:string;rollId:string});
        if(!result.ok)return sendError(reply,result.error,request.id);reply.header("cache-control","no-store");return {roll:result.value,requestId:request.id};
      },
      get_characters_characterId_rolls_rollId_push_options:async(request,reply)=>{
        const params=request.params as {characterId:string;rollId:string};const result=await characters.pushOptions(ctxOf(request),params);
        if(!result.ok)return sendError(reply,result.error,request.id);reply.header("cache-control","no-store");return {options:result.value,requestId:request.id};
      },
      post_characters_characterId_rolls_rollId_push:async(request,reply)=>{
        const params=request.params as {characterId:string;rollId:string};const body=request.body as {expectedRevision:number;idempotencyKey:string};
        const result=await characters.apply(ctxOf(request),{kind:"pushRoll",characterId:params.characterId,parentRollId:params.rollId,...body});
        if(!result.ok)return sendError(reply,result.error,request.id);return {result:toCommandResultDto(result.value),requestId:request.id};
      },
      post_characters_characterId_actions_actionId: async (request, reply) => {
        const params = request.params as { characterId: string; actionId: string };
        const body = request.body as {
          inputs?: Record<string, unknown>;
          targetCharacterId?: string;
          respondsTo?: string;
          audience?: "owner_only" | "gm_only" | "campaign";
          entryId?: string;
          expectedRevision: number;
          idempotencyKey: string;
        };
        const command: CharacterCommand = {
          kind: "executeAction",
          characterId: params.characterId,
          actionId: params.actionId,
          inputs: body.inputs ?? {},
          ...(body.targetCharacterId === undefined ? {} : { targetCharacterId: body.targetCharacterId }),
          ...(body.respondsTo === undefined ? {} : { respondsTo: body.respondsTo }),
          expectedRevision: body.expectedRevision,
          idempotencyKey: body.idempotencyKey,
          ...(body.audience === undefined ? {} : { audience: body.audience }),
          ...(body.entryId === undefined ? {} : { entryId: body.entryId }),
        };
        const result = await characters.apply(ctxOf(request), command);
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { result: toCommandResultDto(result.value), requestId: request.id };
      },

      post_characters_characterId_entries: async (request, reply) => {
        const params = request.params as { characterId: string };
        const body = request.body as {
          entry: {
            source?:EntrySource;
            entryId: string;
            slotId: string;
            templateId: string | null;
            extensionId?: string;
            values: Record<string, unknown>;
            quantity?: number;
          };
          expectedRevision: number;
          idempotencyKey: string;
        };
        const command: CharacterCommand = {
          kind: "addEntry",
          characterId: params.characterId,
          entry: {
            entryId: body.entry.entryId,
            ...(body.entry.source === undefined ? {} : {source:body.entry.source}),
            slotId: body.entry.slotId,
            templateId: body.entry.templateId,
            ...(body.entry.extensionId === undefined ? {} : { extensionId: body.entry.extensionId }),
            values: body.entry.values,
            ...(body.entry.quantity === undefined ? {} : { quantity: body.entry.quantity }),
          },
          expectedRevision: body.expectedRevision,
          idempotencyKey: body.idempotencyKey,
        };
        const result = await characters.apply(ctxOf(request), command);
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { result: toCommandResultDto(result.value), requestId: request.id };
      },

      delete_characters_characterId_entries_entryId: async (request, reply) => {
        const params = request.params as { characterId: string; entryId: string };
        const body = request.body as { expectedRevision: number; idempotencyKey: string };
        const command: CharacterCommand = {
          kind: "removeEntry",
          characterId: params.characterId,
          entryId: params.entryId,
          expectedRevision: body.expectedRevision,
          idempotencyKey: body.idempotencyKey,
        };
        const result = await characters.apply(ctxOf(request), command);
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { result: toCommandResultDto(result.value), requestId: request.id };
      },

      patch_characters_characterId_entries_entryId: async (request, reply) => {
        const params = request.params as { characterId: string; entryId: string };
        const body = request.body as {
          values: Record<string, unknown>;
          quantity?: number;
          expectedRevision: number;
          idempotencyKey: string;
        };
        const command: CharacterCommand = {
          kind: "updateEntryValues",
          characterId: params.characterId,
          entryId: params.entryId,
          values: body.values,
          ...(body.quantity === undefined ? {} : { quantity: body.quantity }),
          expectedRevision: body.expectedRevision,
          idempotencyKey: body.idempotencyKey,
        };
        const result = await characters.apply(ctxOf(request), command);
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { result: toCommandResultDto(result.value), requestId: request.id };
      },

      get_characters_characterId_templates: async (request, reply) => {
        const params = request.params as { characterId: string };
        const result = await characters.listEntryTemplates(ctxOf(request), {
          characterId: params.characterId,
        });
        if (!result.ok) return sendError(reply, result.error, request.id);
        reply.header("cache-control", "private");
        return { templates: result.value, requestId: request.id };
      },

      patch_characters_characterId: async (request, reply) => {
        const params = request.params as { characterId: string };
        const body = request.body as {
          command: "rename" | "archive" | "recover";
          name?: string;
          expectedRevision: number;
          idempotencyKey: string;
        };
        const command: CharacterManagementCommand =
          body.command === "rename"
            ? {
                kind: "rename",
                characterId: params.characterId,
                name: body.name as string,
                expectedRevision: body.expectedRevision,
                idempotencyKey: body.idempotencyKey,
              }
            : body.command === "archive"
              ? {
                  kind: "archive",
                  characterId: params.characterId,
                  expectedRevision: body.expectedRevision,
                  idempotencyKey: body.idempotencyKey,
                }
              : {
                  kind: "recover",
                  characterId: params.characterId,
                  expectedRevision: body.expectedRevision,
                  idempotencyKey: body.idempotencyKey,
                };
        const result = await characters.manage(ctxOf(request), command);
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { result: toCommandResultDto(result.value), requestId: request.id };
      },

      post_characters_characterId_ownership_transfer: async (request, reply) => {
        const params = request.params as { characterId: string };
        const body = request.body as { toUserId: string; expectedRevision: number; idempotencyKey: string };
        const command: CharacterManagementCommand = {
          kind: "transferOwnership",
          characterId: params.characterId,
          toUserId: body.toUserId,
          expectedRevision: body.expectedRevision,
          idempotencyKey: body.idempotencyKey,
        };
        const result = await characters.manage(ctxOf(request), command);
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { result: toCommandResultDto(result.value), requestId: request.id };
      },

      get_characters_characterId_composition_options: async (request, reply) => {
        const params = request.params as { characterId: string };
        const result = await characters.listVersionOptions(ctxOf(request), { characterId: params.characterId });
        if (!result.ok) return sendError(reply, result.error, request.id);
        reply.header("cache-control", "private, no-store");
        return { options: toCompositionOptionsDto(result.value), requestId: request.id };
      },

      post_characters_characterId_composition_check: async (request, reply) => {
        const params = request.params as { characterId: string };
        const body = request.body as { target: unknown };
        const result = await characters.checkVersionChange(ctxOf(request), {
          characterId: params.characterId,
          target: body.target,
        });
        if (!result.ok) return sendError(reply, result.error, request.id);
        reply.header("cache-control", "private, no-store");
        return { check: result.value, requestId: request.id };
      },

      post_characters_characterId_composition: async (request, reply) => {
        const params = request.params as { characterId: string };
        const body = request.body as { target: Composition; expectedRevision: number; idempotencyKey: string };
        const result = await characters.manage(ctxOf(request), {
          kind: "changeVersion",
          characterId: params.characterId,
          target: body.target,
          expectedRevision: body.expectedRevision,
          idempotencyKey: body.idempotencyKey,
        });
        if (!result.ok) return sendError(reply, result.error, request.id);
        return { result: toCommandResultDto(result.value), requestId: request.id };
      },

      post_characters_characterId_duplicate: async (request, reply) => {
        const params = request.params as { characterId: string };
        const body = request.body as { idempotencyKey: string };
        const result = await characters.duplicate(ctxOf(request), {
          characterId: params.characterId,
          idempotencyKey: body.idempotencyKey,
        });
        if (!result.ok) return sendError(reply, result.error, request.id);
        return reply.code(201).send({ character: toCharacterDto(result.value), requestId: request.id });
      },

      get_characters_characterId_activity: async (request, reply) => {
        const params = request.params as { characterId: string };
        const query = request.query as { limit?: string; cursor?: string } | undefined;
        const rawLimit = query?.limit;
        const limit = rawLimit === undefined ? 20 : Number(rawLimit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
          return sendError(reply, badRequest("limit must be an integer from 1 through 100."), request.id);
        }
        const result = await characters.listActivity(ctxOf(request), {
          characterId: params.characterId,
          limit,
          cursor: query?.cursor ?? null,
        });
        if (!result.ok) return sendError(reply, result.error, request.id);
        reply.header("cache-control", "private");
        return {
          events: result.value.events.map(toActivityEventDto),
          nextCursor: result.value.nextCursor,
          requestId: request.id,
        };
      },

      post_characters_characterId_exports: async (request, reply) => {
        const params = request.params as { characterId: string };
        const result = await characters.exportCharacter(ctxOf(request), { characterId: params.characterId });
        if (!result.ok) return sendError(reply, result.error, request.id);
        const document = result.value;
        setReadHeaders(reply, document.revision, document.packageChecksum, document.schemaVersion);
        reply.header("content-type", "application/vnd.sweetroll.character+json;version=1");
        // Pre-serialize as a Buffer so the vendor content-type isn't rewritten to
        // include Fastify's default `; charset=utf-8`.
        return Buffer.from(JSON.stringify(document), "utf8");
      },
    };

    for (const route of charactersRouteDefinitions) {
      const response = toFastifyResponses(route.schema.response);
      const schema = response === undefined ? route.schema : { ...route.schema, response };
      app[route.method](route.path, { schema,
        ...((route.path.includes("/portrait") || route.path.includes("/image")) ? { onRequest: async (_request: FastifyRequest, reply: FastifyReply) => { reply.header("cache-control", "private, no-store").header("x-content-type-options", "nosniff"); } } : {}),
        ...((route.path.endsWith("/portrait") || route.path.endsWith("/image")) && route.method === "put" ? { bodyLimit: 8 * 1024 * 1024, config: { browserRateBucket: "upload" } } : {}),
        ...((route.path.includes("/physical-rolls") || route.path.includes("/entries") || route.path.includes("/rolls/") || route.path.includes("/portrait")) ? { validatorCompiler: strictInputCompiler } : {}) }, handlers[route.operationId]!);
    }
  };
