import { createPhysicalRolls, type PhysicalEvidence, type PhysicalRolls } from "./physical-rolls.js";
import { createCharacterImages, type CharacterImages } from "./images.js";
import { createCharacterEntryImages, type CharacterEntryImages } from "./entry-images.js";
import {canPlaceTemplate} from "../campaigns/templatePolicy.js";
import { campaignRollRequirements, findProjectedAction, targetEntityIds } from "../systems/implementation/runtime/roll-context.js";
import { materializeDefaults, slotsForEntity, templateApplicable, validDefaults } from "../systems/implementation/runtime/effective-entry.js";
import {readPushRoll,mayReadPush,narrowerAudience,type StoredPushRoll} from "./push.js";
import {pushEligibility} from "../systems/implementation/rules/push.js";
import { mapRuntimeError, isFinalizableRuntimeError } from "./runtime-errors.js";
import { moduleFailures, type ErrorReporter } from "../platform/error-reporting.js";
import type { EntrySource, EntrySnapshot } from "../systems/implementation/package/schema/dynamic.js";
import type { createTemplateRepository } from "../campaigns/templatePersistence.js";
import { randomUUID } from "node:crypto";

import type { Pool } from "pg";

import type { RequestContext } from "../systems/authoring.js";
import type {
  CharacterEntryV1,
  ObjectTemplateV1,
  SlotDefinitionV1,
  SystemPackageV1,
  TemplateKind,
} from "../systems/implementation/package/schema/index.js";
import type { SystemAuthoring } from "../systems/authoring.js";
import type { ExtensionAuthoring } from "../systems/extensions.js";
import type { ExtensionRef } from "../systems/runtime.js";
import { sortExtensionRefs } from "./persistence.js";
import type { VersionChoice } from "../systems/implementation/persistence/index.js";
import type { Composition, VersionChangeDirection, VersionChangeReport } from "../systems/runtime.js";
import {
  authorizeCompositionChange,
  classifyCompositionChange,
  compositionActivityKind,
  compositionActivitySummary,
  parseComposition,
  type CompositionChange,
  type CompositionError,
  type CompositionOptions,
} from "../systems/composition-change.js";
import { hashInput } from "../systems/implementation/authoring/assess.js";
import { templateKey, validateEntryForSlot } from "../systems/implementation/runtime/entries.js";
import { createEffectivePackageLoader, throwUnexpectedLoadFailure } from "../systems/implementation/runtime/composition-loader.js";
import { unqualifiedId } from "../systems/implementation/rules/compose.js";
import {
  createPostgresPublishedExtensionLoader,
  createPostgresPublishedPackageLoader,
} from "../systems/implementation/runtime/package-loader.js";
import type {
  CampaignRollContext,
  CharacterProjectionV1,
  RuntimeResolution,
  DefinitionId,
  NominalActionResult,
  NormalizedRoll,
  RuntimeScalar,
  RuntimeStateV1,
  RuntimeValidation,
  VersionDescription,
  SystemRuntime,
  VersionId,
} from "../systems/runtime.js";

import {
  createCharacterPersistenceRepository,
  type ApplyCommandOutcome,
  type ApplyCommandInput,
  type DeferredDeckAction,
  type CampaignRollSelection,
  type CampaignRollOptions,
  type AttachedAuthorization,
  type CampaignMembershipSnapshot,
  type CharacterPageCursor,
  type CharacterPersistenceRepository,
  type CharacterRecord,
  type ManagementMutation,
  type RollAudience,
  type StoredResultScope,
} from "./persistence.js";
import { canReadRoll, isActiveMember, isGameMaster, type MembershipRecord } from "../campaigns/policy.js";
import { ROLL_VISIBILITY_PREDICATE } from "../campaigns/persistence.js";
import { claimExecution } from "./idempotency.js";
import { buildAttachedCharacterExportDocument, buildCharacterExportDocument } from "./export.js";

export type { RequestContext } from "../systems/authoring.js";
export type { RollAudience } from "./persistence.js";

export type CharacterId = string;
export type UserId = string;
export type ExecutionId = string;

const CREATE_COMMAND_KIND = "character_create";
const DUPLICATE_COMMAND_KIND = "character_duplicate";
const COMMAND_KIND: Record<CharacterCommand["kind"], string> = {
  setField: "character_set_field",
  bumpResource: "character_bump_resource",
  adjustResource: "character_adjust_resource",
  applyRoll: "character_apply_roll",
  setResource: "character_set_resource",
  executeAction: "character_execute_action",
  pushRoll: "character_push_roll",
  addEntry: "character_add_entry",
  removeEntry: "character_remove_entry",
  updateEntryValues: "character_update_entry_values",
};
const MANAGEMENT_COMMAND_KIND: Record<CharacterManagementCommand["kind"], string> = {
  rename: "character_rename",
  transferOwnership: "character_transfer_ownership",
  archive: "character_archive",
  recover: "character_recover",
  changeVersion: "character_change_version",
};
const MANAGEMENT_ACTIVITY_KIND: Record<CharacterManagementCommand["kind"], string> = {
  rename: "character_renamed",
  transferOwnership: "character_ownership_transferred",
  archive: "character_archived",
  recover: "character_recovered",
  changeVersion: "system_version_upgraded",
};
const MANAGEMENT_AUDIT_KIND: Record<CharacterManagementCommand["kind"], string> = {
  rename: "character_renamed",
  transferOwnership: "character_ownership_transferred",
  archive: "character_archived",
  recover: "character_recovered",
  changeVersion: "system_version_upgraded",
};
const MANAGEMENT_AUDIT_SUMMARY: Record<CharacterManagementCommand["kind"], string> = {
  rename: "Character renamed",
  transferOwnership: "Character ownership transferred",
  archive: "Character archived",
  recover: "Character recovered",
  changeVersion: "System version upgraded",
};
const LEASE_MS = 60 * 1000;
const REPLAY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_PAGE_LIMIT = 100;
const NOT_FOUND_MESSAGE = "The requested character does not exist.";
const MISMATCH_MESSAGE = "This idempotency key was already used with different input.";
const REPLAY_EXPIRED_MESSAGE = "The replay window for this idempotency key has expired. Retry with a new key.";
const ARCHIVED_MESSAGE = "Archived characters reject play commands until recovered.";
const IN_PROGRESS_MESSAGE = "Another request is already processing this idempotency key.";

export type CharacterErrorCode =
  | "bad_request"
  | "not_found"
  | "conflict"
  | "idempotency_mismatch"
  | "command_in_progress"
  | "invalid_value"
  | "internal"
  | "temporarily_unavailable"
  /**
   * I6 Task 5: the mutation already committed, but its saved result can no
   * longer be disclosed under the current policy/placement generation (e.g.
   * a replay after removal and rejoin). Stale state is never replayed and
   * the command is never re-executed; retry with a new idempotency key.
   */
  | "result_unavailable";

export type CharacterError = {
  pushReason?: string;
  code: CharacterErrorCode;
  message: string;
  definitionId?: DefinitionId;
  latestRevision?: number | null;
  diagnostics?: RuntimeValidation[];
  actionDiagnostics?: import("../systems/runtime.js").ActionEvaluationDiagnostic[];
  changedDefinitionIds?: DefinitionId[];
  activityCursor?: string | null;
  cacheDisposition?: "retain" | "replace" | "purge";
};

export type CharacterResult<T> = { ok: true; value: T } | { ok: false; error: CharacterError };

export type Reconciliation = {
  characterId: CharacterId;
  baseRevision: number | null;
  revision: number;
  packageChecksum: string;
  projectionVersion: "1.0";
  commandExecutionId: ExecutionId;
  replayExpiresAt: string;
  replayed: boolean;
  changedDefinitionIds: DefinitionId[];
  activityCursor: string | null;
  cacheDisposition: "retain" | "replace" | "purge";
};

export type CharacterView = {
  characterId: CharacterId;
  /**
   * Standalone owner. NULL while attached to a campaign: attached views
   * represent campaign custody (campaignId/controllers) rather than
   * inventing an owner user. Existing standalone views keep this populated.
   */
  ownerId: UserId | null;
  /** Campaign custody; NULL for standalone characters (ownership union). */
  campaignId: string | null;
  /** Active controllers; empty for standalone characters. */
  controllers: UserId[];
  placementGeneration: number;
  /** Immutable adopter; NULL for standalone and campaign-created sheets. */
  returnOwnerId: UserId | null;
  name: string;
  systemVersionId: VersionId;
  /** Design 6.8: extension versions the character is built on. */
  extensions: ExtensionRef[];
  entityDefinitionId: DefinitionId;
  revision: number;
  lifecycle: "active" | "archived";
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  state: RuntimeStateV1;
  derivedValues: Record<DefinitionId, RuntimeScalar>;
  validations: RuntimeValidation[];
  projection: CharacterProjectionV1;
  reconciliation: Reconciliation;
};

export type CharacterSummary = {
  characterId: CharacterId;
  name: string;
  entityDefinitionId: DefinitionId;
  systemVersionId: VersionId;
  revision: number;
  lifecycle: "active" | "archived";
  updatedAt: Date;
};

export type CharacterPage = {
  characters: CharacterSummary[];
  nextCursor: string | null;
};

export type CreateCharacter = {
  systemVersionId: VersionId;
  /** Design 6.8: extension versions to build the character on (one per extension). */
  extensions?: ExtensionRef[];
  entityDefinitionId: DefinitionId;
  name: string;
  initialValues?: Record<DefinitionId, unknown>;
  /** Design 6.1: a row of the entity's preset dataset to copy values from. */
  presetId?: DefinitionId;
  idempotencyKey: string;
};

export type CharacterCreationOptions = VersionDescription & {
  /**
   * Design 6.8 (E6): the system's owned and public extensions at their latest
   * version that fit this base version, for the optional creation picker.
   */
  extensions?: Array<{ extensionId: string; name: string; versionId: VersionId; semanticVersion: string }>;
};

export type CreationOptionsInput = {
  systemVersionId: VersionId;
  includeFields?: boolean;
};

export type CreationVersionEntry = {
  versionId: VersionId;
  systemId: string;
  systemName: string;
  semanticVersion: string;
  createdAt: string;
};

export type CreationVersions = {
  versions: CreationVersionEntry[];
  nextCursor: string | null;
};

export type ListCreationVersions = {
  limit?: number;
  cursor?: string | null;
  q?: string | null;
  systemId?: string | null;
};

export type ListCharacters = {
  limit: number;
  cursor: string | null;
};

export type DuplicateCharacter = {
  characterId: CharacterId;
  idempotencyKey: string;
};

// ---------------------------------------------------------------------------
// Types for later slices (public contract defined now; implemented in Task 6+)
// ---------------------------------------------------------------------------

export type CharacterFieldSetCommand = {
  kind: "setField";
  characterId: CharacterId;
  fieldId: DefinitionId;
  value: unknown;
  expectedRevision: number;
  idempotencyKey: string;
};

export type CharacterResourceBumpCommand = {
  kind: "bumpResource";
  characterId: CharacterId;
  resourceId: DefinitionId;
  direction: "up" | "down";
  expectedRevision: number;
  idempotencyKey: string;
};

export type CharacterActionCommand = CampaignRollSelection & {
  kind: "executeAction";
  characterId: CharacterId;
  actionId: DefinitionId;
  inputs: Record<DefinitionId, unknown>;
  expectedRevision: number;
  idempotencyKey: string;
  /**
   * Task 5: template-granted actions execute against the named character
   * entry (runtime resolves the template from the package and the entry
   * from state). Absent = entity action (unchanged path). New entry
   * add/remove/edit commands belong to Task 7; only execution wires
   * through here.
   */
  entryId?: string;
  /**
   * I6 Task 8: requested roll audience. Standalone actions accept only
   * `owner_only`/omitted. Attached actions accept the full vocabulary; when
   * omitted the campaign default applies. The requested value (or its
   * omission) is part of the idempotency input hash: a changed explicit
   * audience on the same key mismatches instead of widening the stored roll.
   * The effective audience is fixed at first claim and recorded in the
   * receipt scope; same-key replays reuse it even if the default changes.
   */
  audience?: RollAudience;
};

export type CharacterPushCommand={kind:"pushRoll";characterId:CharacterId;parentRollId:string;expectedRevision:number;idempotencyKey:string};
export type PushOptions={canPush:boolean;reason:string|null;eligibleDiceIds:string[];revision:number;nextAttempt:number;maxAttempts:number};

/** Design 6.3: apply an amount (damage, healing, spending) in one atomic command. */
export type CharacterResourceAdjustCommand = {
  kind: "adjustResource";
  characterId: CharacterId;
  resourceId: DefinitionId;
  delta: number;
  expectedRevision: number;
  idempotencyKey: string;
};

/**
 * Design 6.3 (SRD gaps S6, owner decision 2026-11-21, G5): apply a saved
 * roll's total to a resource, such as damage to hit points. Rolls still never
 * change characters on their own; a person who may edit this character
 * chooses to apply a roll they can see, from the same campaign (or, for a
 * standalone character, one of its own rolls).
 */
export type CharacterApplyRollCommand = {
  kind: "applyRoll";
  characterId: CharacterId;
  resourceId: DefinitionId;
  rollId: string;
  direction: "subtract" | "add";
  expectedRevision: number;
  idempotencyKey: string;
};

/** Design 6.3: direct input of a resource's current value and/or maximum. */
export type CharacterResourceSetCommand = {
  kind: "setResource";
  characterId: CharacterId;
  resourceId: DefinitionId;
  current?: number;
  max?: number;
  expectedRevision: number;
  idempotencyKey: string;
};

export type CharacterCommand =
  | CharacterPushCommand
  | CharacterResourceAdjustCommand
  | CharacterApplyRollCommand
  | CharacterResourceSetCommand
  | CharacterFieldSetCommand
  | CharacterResourceBumpCommand
  | CharacterActionCommand
  | CharacterAddEntryCommand
  | CharacterRemoveEntryCommand
  | CharacterUpdateEntryValuesCommand;

/**
 * Task 7: player-managed dynamic entries (inventory, talents, spells,
 * effects). Entry commands carry no audience: they mutate plain state
 * values and never produce rolls (setField/bumpResource parity).
 */
export type CharacterEntryInput = {
  source?: EntrySource;
  entryId: string;
  slotId: DefinitionId;
  templateId: DefinitionId | null;
  /** Design 6.8: extension of `templateId`; absent for base templates. */
  extensionId?: string;
  values: Record<string, unknown>;
  quantity?: number;
};

export type CharacterAddEntryCommand = {
  kind: "addEntry";
  characterId: CharacterId;
  entry: CharacterEntryInput;
  expectedRevision: number;
  idempotencyKey: string;
};

export type CharacterRemoveEntryCommand = {
  kind: "removeEntry";
  characterId: CharacterId;
  entryId: string;
  expectedRevision: number;
  idempotencyKey: string;
};

export type CharacterUpdateEntryValuesCommand = {
  kind: "updateEntryValues";
  characterId: CharacterId;
  entryId: string;
  values: Record<string, unknown>;
  quantity?: number;
  slotId?: DefinitionId;
  expectedRevision: number;
  idempotencyKey: string;
};

/**
 * Task 7: template catalog for the sheet add flow. Only the metadata the
 * picker and granted-action buttons need; entry values stay server-side.
 */
export type EntryTemplateSummary = {
  source?: EntrySource;
  /** Design 6.8: extension of a system template; absent for base templates. */
  extensionId?: string;
  /** Design 6.8 (E6): the extension's name, so pickers can group by origin. */
  extensionName?: string;
  defaultQuantity?: number;
  id: DefinitionId;
  label: string;
  kind: TemplateKind;
  fields: ObjectTemplateV1["fields"];
  grantedActions: Array<{
    id: DefinitionId;
    label: string;
    actionKind: "roll" | "resourceBump";
    target?: { entityId: DefinitionId };
    respondsTo?: true;
    inputs: Array<{
      id: DefinitionId;
      label: string;
      valueType: "integer" | "decimal" | "boolean" | "text";
      required: boolean;
      default: RuntimeScalar;
    }>;
  }>;
};

export type CharacterRenameCommand = {
  kind: "rename";
  characterId: CharacterId;
  name: string;
  expectedRevision: number;
  idempotencyKey: string;
};

export type CharacterTransferCommand = {
  kind: "transferOwnership";
  characterId: CharacterId;
  toUserId: UserId;
  expectedRevision: number;
  idempotencyKey: string;
};

export type CharacterArchiveCommand = {
  kind: "archive";
  characterId: CharacterId;
  expectedRevision: number;
  idempotencyKey: string;
};

export type CharacterRecoverCommand = {
  kind: "recover";
  characterId: CharacterId;
  expectedRevision: number;
  idempotencyKey: string;
};

export type CharacterDeck = { deckId: DefinitionId; label: string; total: number; remaining: number };

export type CharacterManagementCommand =
  | CharacterRenameCommand
  | CharacterTransferCommand
  | CharacterArchiveCommand
  | CharacterRecoverCommand
  | CharacterVersionChangeCommand;

/**
 * Design 6.7/6.8 (extensions plan E5): move a standalone character to another
 * composition of its system — one base upgrade, or one extension added,
 * removed or upgraded — or back to the composition recorded before its most
 * recent change.
 */
export type CharacterVersionChangeCommand = {
  kind: "changeVersion";
  characterId: CharacterId;
  target: Composition;
  expectedRevision: number;
  idempotencyKey: string;
};

export type { VersionChoice } from "../systems/implementation/persistence/index.js";

export type CharacterVersionOptions = CompositionOptions;

export type CharacterVersionCheck = {
  revision: number;
  direction: VersionChangeDirection;
  change: CompositionChange;
  report: Omit<VersionChangeReport, "nextState">;
};

export type CharacterCommandResult = {
  character: CharacterView;
  roll: NormalizedRoll | null;
  rollId?: string | null;
  /**
   * Task 5: activity-only outcome of a nominal granted action (display
   * text). Set by executeAction when the runtime returns one; omitted
   * (read as null) by every other command. Persisted on the receipt so
   * idempotent replays return it. Optional so pre-existing producers
   * management keep compiling unchanged.
   */
  nominal?: NominalActionResult | null;
};

export type ListCharacterActivity = {
  characterId: CharacterId;
  limit: number;
  cursor: string | null;
};

export type CharacterActivityEvent = {
  roll?: NormalizedRoll;
  id: string;
  characterRevision: number;
  kind: string;
  payload: unknown;
  rollId: string | null;
  requestId: string;
  occurredAt: Date;
};

export type CharacterActivityPage = {
  events: CharacterActivityEvent[];
  nextCursor: string | null;
};

export type ExportCharacter = { characterId: CharacterId };

export type CharacterExportV1 = {
  schemaVersion: "1.0";
  mediaType: "application/vnd.sweetroll.character+json;version=1";
  characterId: CharacterId;
  name: string;
  entityDefinitionId: DefinitionId;
  lifecycle: "active" | "archived";
  createdAt: string;
  updatedAt: string;
  systemVersionId: VersionId;
  /** Design 6.8: extension versions the state is built on; omitted when none. Identity only, no content. */
  extensions?: ExtensionRef[];
  packageChecksum: string;
  revision: number;
  state: RuntimeStateV1;
};

// ---------------------------------------------------------------------------
// Interface
// ---------------------------------------------------------------------------

type CharacterAccess = { standaloneOnly?: boolean };
type CommandAccess = CharacterAccess & { physical?: PhysicalEvidence };

export type ReferenceDataRead =
  | { datasets: Array<{ datasetId: string; label: string; records: number }> }
  | { dataset: { datasetId: string; label: string; records: Array<{ id: string; label: string; values: Record<string, string | number | boolean | null> }> } };

export interface Characters extends CharacterImages, CharacterEntryImages {
  physicalRolls?: PhysicalRolls;
  rollOptions(ctx: RequestContext, request: { characterId: string; actionId: string; entryId?: string }): Promise<CharacterResult<CampaignRollOptions>>;
  readRoll(ctx:RequestContext,input:{characterId:CharacterId;rollId:string}):Promise<CharacterResult<NormalizedRoll>>;
  pushOptions(ctx:RequestContext,input:{characterId:CharacterId;rollId:string}):Promise<CharacterResult<PushOptions>>;
  create(ctx: RequestContext, input: CreateCharacter): Promise<CharacterResult<CharacterView>>;
  creationOptions(
    ctx: RequestContext,
    input: CreationOptionsInput,
  ): Promise<CharacterResult<CharacterCreationOptions>>;
  listCreationVersions(
    ctx: RequestContext,
    input: ListCreationVersions,
  ): Promise<CharacterResult<CreationVersions>>;
  list(ctx: RequestContext, input: ListCharacters): Promise<CharacterResult<CharacterPage>>;
  duplicate(ctx: RequestContext, input: DuplicateCharacter): Promise<CharacterResult<CharacterView>>;
  open(ctx: RequestContext, characterId: CharacterId, access?: CharacterAccess): Promise<CharacterResult<CharacterView>>;

  apply(ctx: RequestContext, input: CharacterCommand, access?: CommandAccess): Promise<CharacterResult<CharacterCommandResult>>;
  /**
   * Task 7: template catalog for one character's sheet add flow, authorized
   * exactly like `open` (standalone owner, attached campaign-authorized).
   */
  listEntryTemplates(
    ctx: RequestContext,
    input: { characterId: CharacterId },
  ): Promise<CharacterResult<EntryTemplateSummary[]>>;
  /**
   * Design 6.4 (C13): card counts of the decks this sheet's system defines.
   * An attached sheet reads the campaign's shared decks, a standalone sheet
   * its own. Authorized like `open`.
   */
  listDecks(ctx: RequestContext, input: { characterId: CharacterId }): Promise<CharacterResult<CharacterDeck[]>>;
  /**
   * Design 6.1 (SRD gaps S2): the reference tables of a system, for anyone
   * who may use the version or read a character pinned to it. Without
   * `datasetId` the tables are listed; with it, one table and its records.
   */
  /** Design 6.3 (S6): recent saved rolls with a positive total that this character's editor may apply to it. */
  listApplicableRolls(ctx: RequestContext, input: { characterId: CharacterId }): Promise<CharacterResult<Array<{ rollId: string; output: string; total: number }>>>;
  readReferenceData(
    ctx: RequestContext,
    input: ({ characterId: CharacterId } | { versionId: string }) & { datasetId?: string },
  ): Promise<CharacterResult<ReferenceDataRead>>;
  manage(
    ctx: RequestContext,
    input: CharacterManagementCommand,
  ): Promise<CharacterResult<CharacterCommandResult>>;
  listVersionOptions(
    ctx: RequestContext,
    input: { characterId: CharacterId },
  ): Promise<CharacterResult<CharacterVersionOptions>>;
  checkVersionChange(
    ctx: RequestContext,
    input: { characterId: CharacterId; target: unknown },
  ): Promise<CharacterResult<CharacterVersionCheck>>;

  listActivity(
    ctx: RequestContext,
    input: ListCharacterActivity,
  ): Promise<CharacterResult<CharacterActivityPage>>;
  exportCharacter(ctx: RequestContext, input: ExportCharacter): Promise<CharacterResult<CharacterExportV1>>;
}

export type CreateCharactersModuleInput = {
  physicalDiceEnabled?: boolean;
  scanImage?: import("../platform/image-processing.js").ImageScanner;
  pool: Pool;
  runtime: SystemRuntime;
  authorizeVersionUse: SystemAuthoring["authorizeVersionUse"];
  /** Design 6.8; characters cannot be created with extensions without it. */
  authorizeExtensionUse?: ExtensionAuthoring["authorizeExtensionUse"];
  listAuthorizedVersions: SystemAuthoring["listAuthorizedVersions"];
  /** Design 6.7 version choices; version-change operations are unavailable without them. */
  listUpgradeTargets?: SystemAuthoring["listUpgradeTargets"];
  describeVersionChoices?: SystemAuthoring["describeVersionChoices"];
  /** Design 6.8 (E5): extension upgrades and names for composition changes. */
  listExtensionUpgradeTargets?: ExtensionAuthoring["listUpgradeTargets"];
  describeCompositionChoices?: ExtensionAuthoring["describeCompositionChoices"];
  campaignTemplates?: ReturnType<typeof createTemplateRepository>;
  /** Design 11.4: unexpected failures are reported with the request ID. */
  reportError?: ErrorReporter;
  now?: () => Date;
  newId?: () => string;
  newExecutionId?: () => string;
};

export function createCharactersModule(input: CreateCharactersModuleInput): Characters {
  const inputCampaignTemplates = input.campaignTemplates;
  const modulePool = input.pool;
  const repo: CharacterPersistenceRepository = createCharacterPersistenceRepository(input.pool);
  const now = input.now ?? (() => new Date());
  const newId = input.newId ?? (() => randomUUID());
  const newExecutionId = input.newExecutionId ?? (() => randomUUID());
  const unexpected = moduleFailures(input.reportError, "characters");
  // Task 7: entry validation needs the version's slots/templates. The
  // runtime loads the same package internally during resolve; the module
  // loads it directly here (precedent: the direct hashInput import above) so
  // no SystemRuntime surface changes are required.
  const loadPackage = createPostgresPublishedPackageLoader(input.pool);
  // Design 6.8: entries are validated against the character's composition.
  const loadEffective = createEffectivePackageLoader({
    loadPackage,
    loadExtensionPackage: createPostgresPublishedExtensionLoader(input.pool),
  });

  const errors = {
    bad_request: (message: string): CharacterError => ({ code: "bad_request", message }),
    not_found: (message: string = NOT_FOUND_MESSAGE): CharacterError => ({ code: "not_found", message }),
    notFoundPurge: (message: string = NOT_FOUND_MESSAGE): CharacterError => ({
      code: "not_found",
      message,
      cacheDisposition: "purge",
    }),
    mismatch: (): CharacterError => ({ code: "idempotency_mismatch", message: MISMATCH_MESSAGE }),
    replayExpired: (): CharacterError => ({ code: "conflict", message: REPLAY_EXPIRED_MESSAGE }),
    inProgress: (): CharacterError => ({ code: "command_in_progress", message: IN_PROGRESS_MESSAGE }),
    resultUnavailable: (): CharacterError => ({
      code: "result_unavailable",
      message: "The saved result is no longer available under the current policy. Retry with a new idempotency key.",
    }),
    archived: (): CharacterError => ({ code: "conflict", message: ARCHIVED_MESSAGE }),
    conflict: (
      latestRevision: number,
      changedDefinitionIds: DefinitionId[],
      activityCursor: string | null,
    ): CharacterError => ({
      code: "conflict",
      message: "The character has a newer revision. Retry with the latest revision and a new idempotency key.",
      latestRevision,
      changedDefinitionIds,
      activityCursor,
      cacheDisposition: "replace",
    }),
    invalid_value: (message: string, diagnostics?: RuntimeValidation[]): CharacterError => ({
      code: "invalid_value",
      message,
      ...(diagnostics === undefined ? {} : { diagnostics }),
    }),
    internal: (): CharacterError => ({ code: "internal", message: "An internal error occurred." }),
    temporarilyUnavailable: (): CharacterError => ({
      code: "temporarily_unavailable",
      message: "A temporary infrastructure failure occurred.",
    }),
  };

  function toSummary(record: CharacterRecord): CharacterSummary {
    return {
      characterId: record.characterId,
      name: record.name,
      entityDefinitionId: record.entityDefinitionId,
      systemVersionId: record.systemVersionId,
      revision: record.revision,
      lifecycle: record.lifecycle,
      updatedAt: record.updatedAt,
    };
  }

  /**
   * Design 6.8 (decision X2/X6): every requested extension version must be a
   * published version of an active extension of this system that the actor may
   * use, one version per extension, at most 16. Whether the composition fits
   * the base version is checked by the runtime when it resolves.
   */
  async function authorizeExtensions(
    ctx: RequestContext,
    systemId: string,
    extensions: readonly ExtensionRef[],
  ): Promise<CharacterError | null> {
    if (extensions.length === 0) return null;
    if (extensions.length > 16) return errors.bad_request("A character may use at most 16 extensions.");
    if (new Set(extensions.map((ref) => ref.extensionId)).size !== extensions.length) {
      return errors.bad_request("Use one version of each extension.");
    }
    if (input.authorizeExtensionUse === undefined) return errors.not_found();
    for (const ref of extensions) {
      const use = await input.authorizeExtensionUse(ctx, ref.versionId);
      if (!use.ok || use.value.extensionId !== ref.extensionId || use.value.baseSystemId !== systemId) {
        return errors.not_found();
      }
    }
    return null;
  }

  function toView(
    record: CharacterRecord,
    resolved: {
      derivedValues: Record<DefinitionId, RuntimeScalar>;
      validations: RuntimeValidation[];
      projection: CharacterProjectionV1;
      packageChecksum: string;
      changedDefinitionIds: DefinitionId[];
    },
    reconciliationExtras: {
      baseRevision: number | null;
      commandExecutionId: ExecutionId;
      replayExpiresAt: string;
      replayed: boolean;
    },
    placement?: { controllers: UserId[] },
  ): CharacterView {
    return {
      characterId: record.characterId,
      ownerId: record.ownerId,
      campaignId: record.campaignId,
      controllers: placement?.controllers ?? [],
      placementGeneration: record.placementGeneration,
      returnOwnerId: record.returnOwnerId,
      name: record.name,
      systemVersionId: record.systemVersionId,
      extensions: record.extensions,
      entityDefinitionId: record.entityDefinitionId,
      revision: record.revision,
      lifecycle: record.lifecycle,
      archivedAt: record.archivedAt,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      state: record.state,
      derivedValues: resolved.derivedValues,
      validations: resolved.validations,
      projection: resolved.projection,
      reconciliation: {
        characterId: record.characterId,
        baseRevision: reconciliationExtras.baseRevision,
        revision: record.revision,
        packageChecksum: resolved.packageChecksum,
        projectionVersion: "1.0",
        commandExecutionId: reconciliationExtras.commandExecutionId,
        replayExpiresAt: reconciliationExtras.replayExpiresAt,
        replayed: reconciliationExtras.replayed,
        changedDefinitionIds: resolved.changedDefinitionIds,
        activityCursor: null,
        cacheDisposition: "retain",
      },
    };
  }

  function serializeView(view: CharacterView): unknown {
    return {
      ...view,
      archivedAt: view.archivedAt === null ? null : view.archivedAt.toISOString(),
      createdAt: view.createdAt.toISOString(),
      updatedAt: view.updatedAt.toISOString(),
    };
  }

  /**
   * I6 Task 5: stamps the in-transaction controller list onto an attached
   * view before it is sealed into a receipt. Standalone commits pass an
   * empty list, leaving the view unchanged.
   */
  function withControllers(view: CharacterView, controllers: UserId[]): CharacterView {
    if (controllers.length === 0) return view;
    return { ...view, controllers: [...controllers].sort() };
  }

  function deserializeView(stored: unknown): CharacterView {
    const raw = stored as Omit<CharacterView, "archivedAt" | "createdAt" | "updatedAt"> & {
      archivedAt: string | null;
      createdAt: string;
      updatedAt: string;
    };
    return {
      ...raw,
      archivedAt: raw.archivedAt === null ? null : new Date(raw.archivedAt),
      createdAt: new Date(raw.createdAt),
      updatedAt: new Date(raw.updatedAt),
    };
  }

  type StoredCommandOutcome =
    | {
        ok: true;
        value: {
          scope: StoredResultScope;
          character: unknown;
          roll: NormalizedRoll | null;
          rollId?: string | null;
          nominal?: NominalActionResult | null;
        };
      }
    | { ok: false; error: CharacterError; scope?: StoredResultScope };

  type StoredDuplicateOutcome =
    | { ok: true; value: { scope: StoredResultScope; character: unknown } }
    | { ok: false; error: CharacterError };

  function serializeCommandError(error: CharacterError, scope: StoredResultScope = null): StoredCommandOutcome {
    return scope === null ? { ok: false, error } : { ok: false, error, scope };
  }

  function serializeDuplicateError(error: CharacterError): StoredDuplicateOutcome {
    return { ok: false, error };
  }

  function replayDuplicateOutcome(resultJson: unknown): CharacterResult<CharacterView> {
    const stored = resultJson as StoredDuplicateOutcome;
    if (!stored.ok) return { ok: false, error: stored.error };
    const view = deserializeView(stored.value.character);
    return {
      ok: true,
      value: { ...view, reconciliation: { ...view.reconciliation, replayed: true } },
    };
  }

  // I6 Task 1: a completed execution must never disclose its saved sheet/roll
  // to an actor who no longer owns the character. Executions are actor-scoped,
  // but ownership can move (transfer) after completion, so every early replay
  // reauthorizes current ownership before replayStoredOutcome/replayDuplicateOutcome.
  // Denied replays return the same generic inaccessible error the method uses
  // for a foreign character, without invoking Runtime.
  //
  // I6 Task 4 extends the same discipline to placement scope: a stored
  // standalone outcome must never replay once the character is attached to a
  // campaign (ownership alone cannot authorize attached data), and the
  // in-transaction already_completed path rechecks scope instead of trusting
  // the pre-transaction snapshot. Denied replays use the method's existing
  // foreign-character error, without invoking Runtime.
  async function denyReplayUnlessOwner(
    ctx: RequestContext,
    characterId: CharacterId,
    denied: () => CharacterError,
  ): Promise<CharacterResult<never> | null> {
    const current = await repo.openOwnedCharacter(characterId, ctx.actorId);
    if (current !== null) return null;
    return { ok: false, error: denied() };
  }

  async function denyStoredOutcomeUnlessStandaloneOwned(
    ctx: RequestContext,
    characterId: CharacterId,
    denied: () => CharacterError,
  ): Promise<CharacterResult<never> | null> {
    const scope = await repo.loadCharacterScope(characterId);
    if (scope === null) return null;
    // Attached since the claim: the standalone receipt is inert. The caller
    // may still be the return owner or a controller, but this method cannot
    // serve campaign-placed data, so it denies exactly like a foreign id.
    if (scope.campaignId !== null) return { ok: false, error: denied() };
    if (scope.ownerId !== ctx.actorId) return { ok: false, error: denied() };
    return null;
  }

  // I6 Task 5: saved results carry their original placement/policy scope
  // inside the receipt envelope (NULL = standalone). Replays reauthorize
  // the CURRENT scope before touching stored bytes: a current right to the
  // returned standalone character never discloses campaign-era receipts,
  // and a campaign receipt never serves a departed actor or a stale
  // policy/placement generation.
  function peekStoredScope(resultJson: unknown): StoredResultScope {
    if (typeof resultJson !== "object" || resultJson === null) return null;
    const outcome = resultJson as {
      ok?: unknown;
      scope?: StoredResultScope;
      value?: { scope?: StoredResultScope };
    };
    if (outcome.ok === true) return outcome.value?.scope ?? null;
    if (outcome.ok === false) return outcome.scope ?? null;
    return null;
  }

  function toMembershipRecord(snapshot: CampaignMembershipSnapshot): MembershipRecord {
    return {
      campaignId: snapshot.campaignId,
      userId: snapshot.userId,
      role: snapshot.role,
      status: snapshot.status,
      generation: snapshot.generation,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };
  }

  /**
   * Campaign read capability for one attached character (NULL unless the
   * actor is an active GM over every attached sheet, or an active
   * controller of this sheet). Reads the characters table only through
   * loadCharacterScope first at call sites that must work without campaign
   * tables; this snapshot itself needs the campaign schema.
   */
  async function loadAttachedSnapshot(
    ctx: RequestContext,
    characterId: CharacterId,
  ): Promise<{ auth: AttachedAuthorization; manager: boolean } | null> {
    const auth = await repo.loadCampaignAuthorization(characterId, ctx.actorId);
    if (auth === null || auth.record.campaignId === null || auth.campaign === null) return null;
    if (auth.membership === null) return null;
    const membership = toMembershipRecord(auth.membership);
    if (!isActiveMember(membership)) return null;
    const manager = isGameMaster(membership);
    if (!manager && !auth.controllers.includes(ctx.actorId)) return null;
    return { auth, manager };
  }

  async function authorizeStoredCampaignOutcome(
    ctx: RequestContext,
    characterId: CharacterId,
    scope: NonNullable<StoredResultScope>,
    denied: () => CharacterError,
  ): Promise<CharacterResult<never> | null> {
    const snapshot = await loadAttachedSnapshot(ctx, characterId);
    if (snapshot === null) return { ok: false, error: denied() };
    // The sheet moved on (returned, or attached elsewhere): the stored
    // campaign bytes stay undisclosed even to a currently capable actor.
    if (snapshot.auth.record.campaignId !== scope.campaignId) {
      return { ok: false, error: denied() };
    }
    const membership = snapshot.auth.membership;
    if (
      membership === null
      || membership.generation !== scope.membershipGeneration
      || snapshot.auth.record.placementGeneration !== scope.placementGeneration
    ) {
      // Still authorized, but the policy/placement generation moved (e.g.
      // removal and rejoin): committed stays committed, the stale result is
      // not replayed, and nothing re-executes.
      return { ok: false, error: errors.resultUnavailable() };
    }
    return null;
  }

  async function authorizeStoredOutcome(
    ctx: RequestContext,
    characterId: CharacterId,
    resultJson: unknown,
    denied: () => CharacterError,
    standaloneOnly = false,
  ): Promise<CharacterResult<never> | null> {
    const scope = peekStoredScope(resultJson);
    if (standaloneOnly) {
      if (scope !== null) return { ok: false, error: denied() };
      return denyReplayUnlessOwner(ctx, characterId, denied);
    }
    const denial=scope===null?await denyStoredOutcomeUnlessStandaloneOwned(ctx,characterId,denied):await authorizeStoredCampaignOutcome(ctx,characterId,scope,denied);
    if(denial)return denial;
    const stored=resultJson as StoredCommandOutcome;
    if(stored.ok&&stored.value.roll?.push){
      const record=await repo.openOwnedCharacter(characterId,ctx.actorId);
      const attached=record?null:await loadAttachedSnapshot(ctx,characterId);
      const current=record??attached?.auth.record;
      const parent=await readPushRoll(input.pool,characterId,stored.value.roll.push.rollId);
      if(!current||!parent||!mayReadPush(parent,ctx.actorId,current,attached?toMembershipRecord(attached.auth.membership!):null))return {ok:false,error:denied()};
    }
    return null;
  }

  /**
   * Reauthorization before conflict details (I6 Task 5): a membership
   * revoked between the pre-transaction snapshot and the conflict must not
   * receive field-level change summaries or activity cursors.
   */
  async function recheckWriteAccess(
    ctx: RequestContext,
    characterId: CharacterId,
    campaignId: string | null,
  ): Promise<boolean> {
    if (campaignId === null) {
      return (await repo.openOwnedCharacter(characterId, ctx.actorId)) !== null;
    }
    return (await loadAttachedSnapshot(ctx, characterId)) !== null;
  }

  function campaignArchivedError(revision: number): CharacterError {
    return {
      code: "conflict",
      message: "The campaign is archived. Authorized reads and exports remain available; sheet edits are rejected until the campaign recovers.",
      latestRevision: revision,
      changedDefinitionIds: [],
      activityCursor: null,
      cacheDisposition: "retain",
    };
  }

  function replayStoredOutcome(resultJson: unknown): CharacterResult<CharacterCommandResult> {
    const stored = resultJson as StoredCommandOutcome;
    if (!stored.ok) return { ok: false, error: stored.error };
    const view = deserializeView(stored.value.character);
    return {
      ok: true,
      value: {
        character: { ...view, reconciliation: { ...view.reconciliation, replayed: true } },
        roll: stored.value.roll,
        rollId: stored.value.rollId ?? null,
        nominal: stored.value.nominal ?? null,
      },
    };
  }

  // -------------------------------------------------------------------------
  // Task 7: entry commands (addEntry/removeEntry/updateEntryValues)
  // -------------------------------------------------------------------------

  const ENTRY_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  /**
   * Shared applyCommandTx outcome handling for play commands. Extracted from
   * apply() verbatim (I6 Task 5 scope discipline preserved); entry commands
   * reuse it so conflict/not_found/archived/replay behave identically.
   */
  async function finishCommandTx(input: {
    ctx: RequestContext;
    outcome: ApplyCommandOutcome;
    characterId: CharacterId;
    expectedRevision: number;
    attachedCampaignId: string | null;
    resultScope: StoredResultScope;
    standaloneOnly?: boolean;
    executionId: string;
    replayExpiresAt: Date;
  }): Promise<CharacterResult<CharacterCommandResult>> {
    const { ctx, outcome, characterId, expectedRevision, attachedCampaignId, resultScope, executionId, replayExpiresAt } = input;
    if (outcome.kind === "already_completed") {
      const placementDenial = await authorizeStoredOutcome(
        ctx, characterId, outcome.resultJson, () => errors.not_found(), input.standaloneOnly,
      );
      if (placementDenial !== null) return placementDenial;
      return replayStoredOutcome(outcome.resultJson);
    }
    if (outcome.kind === "not_found") {
      const error = errors.not_found();
      await repo.finalizeExecutionError({
        executionId,
        resultJson: serializeCommandError(error, resultScope),
        expiresAt: replayExpiresAt,
      });
      return { ok: false, error };
    }
    if (outcome.kind === "precondition_failed") {
      if (!outcome.retryable) await repo.finalizeExecutionError({ executionId, resultJson: serializeCommandError(outcome.error, resultScope), expiresAt: replayExpiresAt });
      return {ok:false,error:outcome.error};
    }
    if (outcome.kind === "archived") {
      const error = errors.archived();
      await repo.finalizeExecutionError({
        executionId,
        resultJson: serializeCommandError(error, resultScope),
        expiresAt: replayExpiresAt,
      });
      return { ok: false, error };
    }
    if (outcome.kind === "conflict") {
      // I6 Task 5: reauthorize before disclosing conflict details. A
      // membership revoked after the snapshot receives the generic
      // denial, never field-level change summaries or cursors.
      const stillAuthorized = await recheckWriteAccess(ctx, characterId, attachedCampaignId);
      if (!stillAuthorized) {
        const error = errors.not_found();
        await repo.finalizeExecutionError({
          executionId,
          resultJson: serializeCommandError(error, resultScope),
          expiresAt: replayExpiresAt,
        });
        return { ok: false, error };
      }
      const changedSinceBase = await repo.changedDefinitionIdsSinceRevision(
        characterId,
        expectedRevision,
        { scopeCampaignId: attachedCampaignId },
      );
      const activityCursor =
        changedSinceBase.latestActivity === null ? null : encodeActivityCursor(changedSinceBase.latestActivity);
      const error = errors.conflict(outcome.latestRevision, changedSinceBase.changedDefinitionIds, activityCursor);
      await repo.finalizeExecutionError({
        executionId,
        resultJson: serializeCommandError(error, resultScope),
        expiresAt: replayExpiresAt,
      });
      return { ok: false, error };
    }

    const stored = outcome.resultJson as StoredCommandOutcome;
    if (!stored.ok) return { ok: false, error: stored.error };
    const view = deserializeView(stored.value.character);
    return { ok: true, value: { character: view, roll: stored.value.roll, rollId: stored.value.rollId ?? null, nominal: stored.value.nominal ?? null } };
  }

  /**
   * Loads the version package for entry validation. The runtime loads the
   * same package during resolve; entry commands load it directly because
   * validation (slots/templates) happens before any runtime intent runs.
   */
  async function loadEntryPackage(
    source: Pick<CharacterRecord, "systemVersionId" | "extensions">,
    executionId: string,
    replayExpiresAt: Date,
    resultScope: StoredResultScope,
  ): Promise<{ ok: true; value: SystemPackageV1 } | { ok: false; error: CharacterError }> {
    const loaded = throwUnexpectedLoadFailure(await loadEffective(source.systemVersionId, source.extensions));
    if (loaded.ok) return loaded;
    if (loaded.error.code === "invalid_package") {
      const mapped = mapRuntimeError({
        code: "invalid_package",
        message: "Published package runtime references are invalid.",
      });
      await repo.finalizeExecutionError({
        executionId,
        resultJson: serializeCommandError(mapped, resultScope),
        expiresAt: replayExpiresAt,
      });
      return { ok: false, error: mapped };
    }
    return { ok: false, error: errors.internal() };
  }

  /**
   * Entry write path. Validation order (plan Task 7): idempotency claim and
   * auth/scope happen in apply() before this runs; here: load package →
   * validateEntryForSlot → mutate entries → resolve observe for the fresh
   * projection → activity (entry_added/entry_removed/entry_updated) →
   * applyCommandTx with the shared outcome handling.
   *
   * Deferred Task 4 decisions, decided here:
   * - Map-key/entryId agreement: the map key is always derived from
   *   entry.entryId on add; remove/update verify the stored entry agrees
   *   with its key and reject otherwise.
   * - Resource entry-value extra keys: lenient (entries.ts validates only
   *   current/max; extras are preserved but never read).
   * - Quantity: enforced on add and update (integer >= 1).
   * - Templated adds fill absent values from template field defaults so a
   *   bare template pick is immediately playable.
   */
  async function applyEntryCommand(
    ctx: RequestContext,
    command: CharacterAddEntryCommand | CharacterRemoveEntryCommand | CharacterUpdateEntryValuesCommand,
    resolveSource: CharacterRecord,
    attachedCampaignId: string | null,
    resultScope: StoredResultScope,
    executionId: string,
    replayExpiresAt: Date,
    standaloneOnly: boolean,
  ): Promise<CharacterResult<CharacterCommandResult>> {
    const fail = async (error: CharacterError): Promise<CharacterResult<CharacterCommandResult>> => {
      await repo.finalizeExecutionError({
        executionId,
        resultJson: serializeCommandError(error, resultScope),
        expiresAt: replayExpiresAt,
      });
      return { ok: false, error };
    };

    const packaged = await loadEntryPackage(resolveSource, executionId, replayExpiresAt, resultScope);
    if (!packaged.ok) return packaged;
    const packageValue=packaged.value;
    const slots: SlotDefinitionV1[] = packaged.value.slots;
    const allowedSlots = standaloneOnly ? slotsForEntity(packageValue, resolveSource.entityDefinitionId) : slots;
    const templates: ObjectTemplateV1[] = packaged.value.templates;
    // RuntimeStateV1.entries is optional: legacy rows decode without it.
    const storedEntries: Record<string, CharacterEntryV1> = resolveSource.state.entries;

    let nextEntries: Record<string, CharacterEntryV1>;
    let selectedSource: Extract<EntrySource, {kind:"campaign"}> | undefined;
    let addedExtensionId: string | undefined;
    let activityKind: "entry_added" | "entry_removed" | "entry_updated";
    let activityFields: Record<string, unknown>;
    let changedDefinitionIds: DefinitionId[];
    let stateChanged: boolean;

    if (command.kind === "addEntry") {
      const entryInput = command.entry;
      if (!isRecord(entryInput)) return fail(errors.bad_request("Entry must be an object."));
      if (typeof entryInput.entryId !== "string" || !ENTRY_ID_PATTERN.test(entryInput.entryId)) {
        return fail(errors.bad_request("Entry id must be a UUID."));
      }
      if (typeof entryInput.slotId !== "string" || entryInput.slotId.length === 0) {
        return fail(errors.bad_request("Entry slot must be a non-empty string."));
      }
      if (
        entryInput.templateId !== null
        && (typeof entryInput.templateId !== "string" || entryInput.templateId.length === 0)
      ) {
        return fail(errors.bad_request("Entry template must be a definition id or null."));
      }
      if (!isRecord(entryInput.values)) return fail(errors.bad_request("Entry values must be an object."));
      if (
        entryInput.quantity !== undefined
        && (!Number.isSafeInteger(entryInput.quantity) || (entryInput.quantity as number) < 1)
      ) {
        return fail(errors.bad_request("Entry quantity must be an integer of at least 1."));
      }
      if (storedEntries[entryInput.entryId] !== undefined) {
        return fail(errors.bad_request("Character entry already exists."));
      }
      if (Object.keys(entryInput).some(key => !["entryId","slotId","templateId","extensionId","source","values","quantity"].includes(key))) return fail(errors.bad_request("Unknown entry input field."));
      // Design 6.8: an extension template is named by its plain ID plus the
      // extension, which must be part of this character's composition.
      if (entryInput.extensionId !== undefined && (
        typeof entryInput.extensionId !== "string"
        || entryInput.templateId === null
        || !resolveSource.extensions.some((ref) => ref.extensionId === entryInput.extensionId)
      )) {
        // Issue #60: a command prepared against an older revision (for example
        // before a campaign removed the extension) reports the revision
        // conflict, so the client refreshes the changed rules.
        if (typeof entryInput.extensionId === "string" && entryInput.templateId !== null && command.expectedRevision !== resolveSource.revision) {
          return finishCommandTx({
            ctx, outcome: { kind: "conflict", latestRevision: resolveSource.revision }, characterId: command.characterId,
            expectedRevision: command.expectedRevision, attachedCampaignId, resultScope, standaloneOnly, executionId, replayExpiresAt,
          });
        }
        return fail(errors.invalid_value("The extension is not part of this character's rules."));
      }
      if (entryInput.source !== undefined) {
        const source = entryInput.source;
        if (!isRecord(source) || !["personal", "system", "campaign"].includes(source.kind as string)) return fail(errors.bad_request("Invalid entry source."));
        const keys = source.kind === "campaign" ? ["kind", "campaignId", "templateId", "templateRevision", "contentRevision"] : source.kind === "system" ? ["kind", "templateId", "extensionId"] : ["kind"];
        if (Object.keys(source).some(key => !keys.includes(key))) return fail(errors.bad_request("Unknown entry source field."));
        if (source.kind === "campaign" && (typeof source.campaignId !== "string" || !ENTRY_ID_PATTERN.test(source.campaignId) || typeof source.templateId !== "string" || !ENTRY_ID_PATTERN.test(source.templateId))) return fail(errors.bad_request("Invalid campaign template reference."));
      }
      let snapshot: EntrySnapshot | undefined;
      let pinnedImage: import("../platform/image-attachment.js").ImageDescriptor | undefined;
      let values = entryInput.values;
      let quantity = entryInput.quantity;
      if (entryInput.source?.kind === "campaign") {
        selectedSource = entryInput.source;
        if (entryInput.templateId !== null || Object.keys(values).length > 0 || quantity !== undefined) return fail(errors.bad_request("Campaign placement accepts a reference only; edit the copy after placement."));
        if (attachedCampaignId === null || selectedSource.campaignId !== attachedCampaignId || input.campaignTemplates === undefined) return fail(errors.not_found());
        if (!Number.isSafeInteger(selectedSource.templateRevision) || selectedSource.templateRevision < 1 || !Number.isSafeInteger(selectedSource.contentRevision) || selectedSource.contentRevision < 1 || !ENTRY_ID_PATTERN.test(selectedSource.templateId)) return fail(errors.bad_request("Invalid campaign template reference."));
        const template = await input.campaignTemplates.read(input.pool, selectedSource);
        if (template === null || template.audience !== "all_players") return fail(errors.not_found());
        if (template.status !== "active" || template.revision !== selectedSource.templateRevision || template.contentRevision !== selectedSource.contentRevision) return fail({code:"conflict",message:"The campaign template has changed. Refresh and explicitly review the selected revision.",cacheDisposition:"replace"});
        pinnedImage = template.image;
        values = {name:template.content.name,description:template.content.description ?? "",notes:template.content.notes ?? ""};
        quantity = template.kind === "item" ? (template.content.defaultQuantity ?? 1) : undefined;
        snapshot = {kind:template.kind,values:{name:template.content.name,description:template.content.description ?? "",notes:template.content.notes ?? ""},...(quantity === undefined ? {} : {quantity})};
        if(template.content.base){
          if(template.content.base.versionId!==resolveSource.systemVersionId || template.content.base.packageChecksum!==packageValue.integrity.checksum) return fail({code:"conflict",message:"Campaign and character rules pins differ.",cacheDisposition:"replace"});
          const base=templates.find(t=>t.id===template.content.base!.templateId);
          const entity=packageValue.entities.find(e=>e.id===resolveSource.entityDefinitionId);
          if(!base || !entity || !validDefaults(base,template.content.defaultValues ?? {}) || !templateApplicable(packageValue,entity,base,entryInput.slotId)) return fail(errors.invalid_value("This system base cannot be used by this character and slot."));
          values=materializeDefaults(base,template.content.defaultValues);
          snapshot={...snapshot,base:structuredClone(template.content.base),defaultValues:structuredClone(values)};
        }
      }
      const candidate: CharacterEntryV1 = {
        entryId: entryInput.entryId,
        slotId: entryInput.slotId,
        templateId: entryInput.templateId,
        ...(typeof entryInput.extensionId === "string" ? { extensionId: entryInput.extensionId } : {}),
        values: structuredClone(values),
        ...(pinnedImage ? { image: structuredClone(pinnedImage) } : {}),
        ...(entryInput.source === undefined ? {} : {source:structuredClone(entryInput.source)}),
        ...(snapshot === undefined ? {} : {snapshot}),
        ...(quantity === undefined ? {} : {quantity}),
      };
      const siblingCount = Object.values(storedEntries).filter((entry) => entry.slotId === candidate.slotId).length;
      const validation = validateEntryForSlot(candidate, allowedSlots, templates, siblingCount);
      if (!validation.ok) return fail(errors.invalid_value(validation.message));
      if (candidate.templateId !== null) {
        const key = templateKey(candidate);
        const template = templates.find((candidateTemplate) => candidateTemplate.id === key);
        if (template === undefined) return fail(errors.invalid_value("Entry template is unknown."));
        if (template.image) candidate.image = structuredClone(template.image);
        for (const field of template.fields) {
          if (Object.hasOwn(candidate.values, field.id)) continue;
          // Computed/image template fields carry no player default and can
          // never validate (see entries.ts), so they are left absent.
          if (field.kind === "computed" || field.kind === "image") continue;
          candidate.values[field.id] = structuredClone(field.default);
        }
      }
      addedExtensionId = candidate.extensionId;
      nextEntries = { ...storedEntries, [candidate.entryId]: candidate };
      activityKind = "entry_added";
      activityFields = {
        entryId: candidate.entryId, slotId: candidate.slotId, templateId: candidate.templateId,
        ...(candidate.extensionId === undefined ? {} : { extensionId: candidate.extensionId }),
      };
      changedDefinitionIds = [candidate.slotId];
      stateChanged = true;
    } else if (command.kind === "removeEntry") {
      const stored = storedEntries[command.entryId];
      if (stored === undefined) return fail(errors.bad_request("Character entry not found."));
      if (stored.entryId !== command.entryId) {
        return fail(errors.bad_request("Character entry reference is invalid."));
      }
      nextEntries = {};
      for (const [key, value] of Object.entries(storedEntries)) {
        if (key !== command.entryId) nextEntries[key] = value;
      }
      activityKind = "entry_removed";
      activityFields = { entryId: stored.entryId, slotId: stored.slotId };
      changedDefinitionIds = [stored.slotId];
      stateChanged = true;
    } else {
      const stored = storedEntries[command.entryId];
      if (stored === undefined) return fail(errors.bad_request("Character entry not found."));
      if (stored.entryId !== command.entryId) {
        return fail(errors.bad_request("Character entry reference is invalid."));
      }
      if (!isRecord(command.values)) return fail(errors.bad_request("Entry values must be an object."));
      if (command.quantity !== undefined && (!Number.isSafeInteger(command.quantity) || command.quantity < 1)) {
        return fail(errors.bad_request("Entry quantity must be an integer of at least 1."));
      }
      const merged = { ...stored.values, ...command.values };
      const candidate: CharacterEntryV1 = {
        ...stored,
        values: merged,
        slotId: command.slotId ?? stored.slotId,
        ...(command.quantity === undefined ? {} : { quantity: command.quantity }),
      };
      const siblingCount = Object.values(storedEntries).filter(
        (entry) => entry.slotId === candidate.slotId && entry.entryId !== stored.entryId,
      ).length;
      const validation = validateEntryForSlot(candidate, allowedSlots, templates, siblingCount);
      if (!validation.ok) return fail(errors.invalid_value(validation.message));
      nextEntries = { ...storedEntries, [stored.entryId]: candidate };
      activityKind = "entry_updated";
      activityFields = { entryId: stored.entryId, slotId: candidate.slotId, values: command.values,
        ...(command.quantity === undefined ? {} : { quantity: command.quantity }) };
      const moved = candidate.slotId !== stored.slotId;
      changedDefinitionIds = moved ? [stored.slotId, candidate.slotId] : [stored.slotId];
      stateChanged = moved || JSON.stringify(merged) !== JSON.stringify(stored.values)
        || candidate.quantity !== stored.quantity;
    }

    const nextState: RuntimeStateV1 = { ...resolveSource.state, entries: nextEntries };
    const resolved = await input.runtime.resolve({
      versionId: resolveSource.systemVersionId,
      extensions: resolveSource.extensions,
      entityId: resolveSource.entityDefinitionId,
      state: nextState,
      intent: { kind: "observe" },
    });
    if (!resolved.ok) {
      const error = mapRuntimeError(resolved.error);
      if (isFinalizableRuntimeError(resolved.error.code)) {
        await repo.finalizeExecutionError({
          executionId,
          resultJson: serializeCommandError(error),
          expiresAt: replayExpiresAt,
        });
      }
      return { ok: false, error };
    }

    const placementSource = selectedSource;
    const entryExtensionId = addedExtensionId;
    const outcome = await repo.applyCommandTx({
      executionId,
      characterId: command.characterId,
      actorId: ctx.actorId,
      expectedRevision: command.expectedRevision,
      nextState: resolved.value.state,
      stateChanged,
      ...(placementSource === undefined && entryExtensionId === undefined ? {} : { precondition: async (client: import("pg").PoolClient): Promise<CharacterError | null> => {
        // Design 6.8 (X9), defence in depth for issue #60: the entry's
        // extension must still be in the locked character's composition.
        if (entryExtensionId !== undefined) {
          const present = await client.query(
            "SELECT 1 FROM character_extensions WHERE character_id = $1 AND extension_id = $2",
            [command.characterId, entryExtensionId],
          );
          if (present.rowCount === 0) return {code:"conflict",message:"The character's rules have changed. Refresh and try again.",cacheDisposition:"replace"};
        }
        if (placementSource === undefined) return null;
        const current = await input.campaignTemplates!.read(client, placementSource);
        if (current === null || current.audience !== "all_players") return errors.not_found();
        return canPlaceTemplate(current) && current.revision === placementSource.templateRevision && current.contentRevision === placementSource.contentRevision ? null : {code:"conflict",message:"The campaign template has changed. Refresh and explicitly review the selected revision.",cacheDisposition:"replace"};
      } }),
      roll: null,
      activity: {
        kind: activityKind,
        payloadJson: { ...activityFields, changedDefinitionIds },
        requestId: ctx.requestId,
      },
      resultExpiresAt: replayExpiresAt,
      ...(attachedCampaignId === null ? {} : { campaign: { campaignId: attachedCampaignId } }),
      buildResult: ({ record, controllers, scope }) => {
        const view = toView(
          record,
          {
            derivedValues: resolved.value.derivedValues,
            validations: resolved.value.validations,
            projection: resolved.value.projection,
            packageChecksum: resolved.value.packageChecksum,
            changedDefinitionIds,
          },
          {
            baseRevision: command.expectedRevision,
            commandExecutionId: executionId,
            replayExpiresAt: replayExpiresAt.toISOString(),
            replayed: false,
          },
        );
        return { ok: true, value: { scope, character: serializeView(withControllers(view, controllers)), roll: null, nominal: null } };
      },
    });

    return finishCommandTx({
      ctx,
      outcome,
      characterId: command.characterId,
      expectedRevision: command.expectedRevision,
      attachedCampaignId,
      resultScope,
      standaloneOnly,
      executionId,
      replayExpiresAt,
    });
  }

  /**
   * Design 6.7/6.8: classify the change, authorize it and run the dry run for
   * a standalone record. The revert target is only the recorded previous
   * composition; any other target makes exactly one authorized change.
   */
  async function planVersionChange(
    ctx: RequestContext,
    record: CharacterRecord,
    target: Composition,
  ): Promise<CharacterResult<{ direction: VersionChangeDirection; change: CompositionChange; report: VersionChangeReport }>> {
    if (input.listUpgradeTargets === undefined || input.describeVersionChoices === undefined) {
      return { ok: false, error: errors.internal() };
    }
    const current: Composition = { systemVersionId: record.systemVersionId, extensions: record.extensions };
    const previous = await repo.loadPreviousComposition(record.characterId);
    const classified = classifyCompositionChange(current, target, previous);
    if (!classified.ok) return { ok: false, error: compositionError(classified.error) };
    const change = classified.value;
    const [described] = await describeOrEmpty(record.systemVersionId);
    if (described === undefined) return { ok: false, error: errors.internal() };
    const listSystemUpgrades = input.listUpgradeTargets;
    const listExtensionUpgrades = input.listExtensionUpgradeTargets;
    const authorizeUse = input.authorizeExtensionUse;
    const allowed = await authorizeCompositionChange(ctx, change, described.systemId, {
      listSystemUpgrades,
      listExtensionUpgrades: listExtensionUpgrades ?? (async () => ({ ok: true, value: [] })),
      authorizeExtensionUse: authorizeUse ?? (async () => ({ ok: false, error: { code: "not_found", message: "" } })),
    });
    if (!allowed.ok) return { ok: false, error: compositionError(allowed.error) };
    const direction: VersionChangeDirection = change.kind === "revert" ? "revert" : "upgrade";
    const checked = await input.runtime.checkVersionChange({
      fromVersionId: record.systemVersionId,
      fromExtensions: record.extensions,
      toVersionId: target.systemVersionId,
      toExtensions: target.extensions,
      entityId: record.entityDefinitionId,
      state: record.state,
      direction,
    });
    if (!checked.ok) return { ok: false, error: mapRuntimeError(checked.error) };
    return { ok: true, value: { direction, change, report: checked.value } };
  }

  async function describeOrEmpty(versionId: VersionId): Promise<VersionChoice[]> {
    const described = await input.describeVersionChoices!([versionId]);
    return described.ok ? described.value : [];
  }

  function compositionError(error: CompositionError): CharacterError {
    switch (error.code) {
      case "invalid_value": return errors.invalid_value(error.message);
      case "bad_request": return errors.bad_request(error.message);
      case "not_found": return errors.not_found(error.message);
      case "internal": return errors.internal();
    }
  }

  function withoutNextState(report: VersionChangeReport): Omit<VersionChangeReport, "nextState"> {
    const { nextState: _nextState, ...rest } = report;
    return rest;
  }

  async function changeVersion(
    ctx: RequestContext,
    command: CharacterVersionChangeCommand,
  ): Promise<CharacterResult<CharacterCommandResult>> {
    if (!Number.isInteger(command.expectedRevision) || command.expectedRevision < 1) {
      return { ok: false, error: errors.bad_request("expectedRevision must be a positive integer.") };
    }
    const target = parseComposition(command.target);
    if (typeof target === "string") return { ok: false, error: errors.bad_request(target) };
    const commandKind = MANAGEMENT_COMMAND_KIND.changeVersion;
    const inputHash = hashInput({
      commandKind,
      characterId: command.characterId,
      expectedRevision: command.expectedRevision,
      target,
    });
    const claimStartedAt = now();
    const claimed = await claimExecution(input.pool, {
      actorId: ctx.actorId,
      commandKind,
      idempotencyKey: command.idempotencyKey,
      inputHash,
      newExecutionId,
      now: claimStartedAt,
      leaseMs: LEASE_MS,
      replayTtlMs: REPLAY_TTL_MS,
    });
    if (claimed.status === "mismatch") return { ok: false, error: errors.mismatch() };
    if (claimed.status === "in_progress") return { ok: false, error: errors.inProgress() };
    if (claimed.status === "expired") return { ok: false, error: errors.replayExpired() };
    if (claimed.status === "replay") {
      const denial = await authorizeStoredOutcome(ctx, command.characterId, claimed.resultJson, () => errors.notFoundPurge(), true);
      if (denial !== null) return denial;
      return replayStoredOutcome(claimed.resultJson);
    }
    const executionId = claimed.executionId;
    const replayExpiresAt = new Date(claimStartedAt.getTime() + REPLAY_TTL_MS);
    const finish = async (error: CharacterError): Promise<CharacterResult<never>> => {
      await repo.finalizeExecutionError({ executionId, resultJson: serializeCommandError(error), expiresAt: replayExpiresAt });
      return { ok: false, error };
    };

    // Stage 2 is standalone only; attached sheets move with their campaign (stage 3).
    const record = await repo.openOwnedCharacter(command.characterId, ctx.actorId);
    if (record === null) return finish(errors.notFoundPurge());
    if (record.revision !== command.expectedRevision) {
      // The dry run must verify exactly the state the transaction will replace.
      const changed = await repo.changedDefinitionIdsSinceRevision(command.characterId, command.expectedRevision, { scopeCampaignId: null });
      const cursor = changed.latestActivity === null ? null : encodeActivityCursor(changed.latestActivity);
      return finish(errors.conflict(record.revision, changed.changedDefinitionIds, cursor));
    }
    const planned = await planVersionChange(ctx, record, target);
    if (!planned.ok) {
      if (planned.error.code === "internal") return planned;
      // A command must not read as "character not found" to the client
      // session; an unavailable target is a conflict with current state.
      if (planned.error.code === "not_found") {
        return finish({ code: "conflict", message: planned.error.message, latestRevision: record.revision, cacheDisposition: "retain" });
      }
      return finish(planned.error);
    }
    const { direction, change, report } = planned.value;
    if (!report.ok || report.nextState === null) {
      const first = report.blockers[0];
      return finish({
        code: "conflict",
        message: `This character cannot move to these rules${first === undefined ? "." : `: ${first.message}`} Check the version first for every blocker.`,
        latestRevision: record.revision,
        cacheDisposition: "retain",
      });
    }
    const nextState = report.nextState;
    const resolved = await input.runtime.resolve({
      versionId: target.systemVersionId,
      extensions: target.extensions,
      entityId: record.entityDefinitionId,
      state: nextState,
      intent: { kind: "observe" },
    });
    if (!resolved.ok) {
      const error = mapRuntimeError(resolved.error);
      if (isFinalizableRuntimeError(resolved.error.code)) return finish(error);
      return { ok: false, error };
    }
    const activityKind = compositionActivityKind(change);
    const from: Composition = { systemVersionId: record.systemVersionId, extensions: sortExtensionRefs(record.extensions) };
    const payload = {
      fromVersionId: record.systemVersionId,
      toVersionId: target.systemVersionId,
      from,
      to: target,
      change,
      direction,
      updatedEntries: report.changedEntries.length,
      addedFields: report.addedFields,
      droppedFields: report.droppedFields,
    };
    const outcome = await repo.applyManagementCommandTx({
      executionId,
      characterId: command.characterId,
      actorId: ctx.actorId,
      expectedRevision: command.expectedRevision,
      mutation: {
        kind: "changeVersion",
        from,
        to: target,
        previous: direction === "upgrade" ? from : null,
        nextState,
        repinEntryIds: report.changedEntries.filter((entry) => entry.imageUpdated).map((entry) => entry.entryId),
      },
      activity: { kind: activityKind, payloadJson: payload, requestId: ctx.requestId },
      audit: {
        kind: activityKind,
        summary: compositionActivitySummary(change),
        requestId: ctx.requestId,
      },
      resultExpiresAt: replayExpiresAt,
      buildResult: ({ record: updated, controllers, scope }) => {
        const view = toView(
          updated,
          {
            derivedValues: resolved.value.derivedValues,
            validations: resolved.value.validations,
            projection: resolved.value.projection,
            packageChecksum: resolved.value.packageChecksum,
            changedDefinitionIds: [],
          },
          { baseRevision: command.expectedRevision, commandExecutionId: executionId, replayExpiresAt: replayExpiresAt.toISOString(), replayed: false },
        );
        const replaced = { ...view, reconciliation: { ...view.reconciliation, cacheDisposition: "replace" as const } };
        return { ok: true, value: { scope, character: serializeView(withControllers(replaced, controllers)), roll: null } };
      },
    });
    if (outcome.kind === "already_completed") {
      const denial = await authorizeStoredOutcome(ctx, command.characterId, outcome.resultJson, () => errors.notFoundPurge(), true);
      if (denial !== null) return denial;
      return replayStoredOutcome(outcome.resultJson);
    }
    if (outcome.kind === "not_found" || outcome.kind === "invalid_target") return finish(errors.notFoundPurge());
    if (outcome.kind === "conflict") {
      if (!(await recheckWriteAccess(ctx, command.characterId, null))) return finish(errors.notFoundPurge());
      const changed = await repo.changedDefinitionIdsSinceRevision(command.characterId, command.expectedRevision, { scopeCampaignId: null });
      const cursor = changed.latestActivity === null ? null : encodeActivityCursor(changed.latestActivity);
      return finish(errors.conflict(outcome.latestRevision, changed.changedDefinitionIds, cursor));
    }
    const stored = outcome.resultJson as StoredCommandOutcome;
    if (!stored.ok) return { ok: false, error: stored.error };
    return { ok: true, value: { character: deserializeView(stored.value.character), roll: null, nominal: null } };
  }

  /**
   * Design 6.3 (S6): the total of a saved roll the actor can see and may apply
   * to this character, or null. A campaign roll must belong to the character's
   * campaign; a standalone character applies only its own rolls.
   */
  async function loadApplicableRollTotal(
    rollId: string,
    record: CharacterRecord,
    actorId: string,
    membership: MembershipRecord | null,
  ): Promise<number | null> {
    if (!/^[0-9a-f-]{36}$/i.test(rollId)) return null;
    const { rows: [roll] } = await input.pool.query<{ total: number; audience: RollAudience; scope_campaign_id: string | null; character_id: string; principal_id: string }>(
      `SELECT total, audience, scope_campaign_id, character_id, COALESCE(audience_actor_id, actor_id) AS principal_id
         FROM character_rolls WHERE id = $1`,
      [rollId],
    );
    if (roll === undefined) return null;
    if (record.campaignId === null) {
      return roll.character_id === record.characterId && roll.scope_campaign_id === null && record.ownerId === actorId ? Number(roll.total) : null;
    }
    if (roll.scope_campaign_id !== record.campaignId) return null;
    return canReadRoll({ roll: { campaignId: record.campaignId, actorId: roll.principal_id, audience: roll.audience }, membership })
      ? Number(roll.total) : null;
  }

  const characters: Characters = {
    ...createCharacterImages({ pool: input.pool, now, ...(input.scanImage ? { scanImage: input.scanImage } : {}), ...(input.reportError ? { reportError: input.reportError } : {}) }),
    ...createCharacterEntryImages({ pool: input.pool, ...(input.scanImage ? { scanImage: input.scanImage } : {}), ...(input.reportError ? { reportError: input.reportError } : {}) }),
    async create(ctx, createInput) {
      const extensions = sortExtensionRefs(createInput.extensions ?? []);
      const inputHash = hashInput({
        systemVersionId: createInput.systemVersionId,
        entityDefinitionId: createInput.entityDefinitionId,
        name: createInput.name,
        initialValues: createInput.initialValues ?? {},
        ...(createInput.presetId === undefined ? {} : { presetId: createInput.presetId }),
        ...(extensions.length === 0 ? {} : { extensions }),
      });

      async function replayCreate(): Promise<CharacterResult<CharacterView> | null> {
        const existing = await repo.loadExecution({
          actorId: ctx.actorId,
          commandKind: CREATE_COMMAND_KIND,
          idempotencyKey: createInput.idempotencyKey,
        });
        if (existing === null) return null;
        const replayedView = deserializeView(existing.resultJson);
        const denial = await denyReplayUnlessOwner(ctx, replayedView.characterId, () => errors.not_found());
        if (denial !== null) return denial;
        if (existing.inputHash !== inputHash) return { ok: false, error: errors.mismatch() };
        if (existing.expiresAt.getTime() <= now().getTime()) return { ok: false, error: errors.replayExpired() };
        return { ok: true, value: {
          ...replayedView, reconciliation: { ...replayedView.reconciliation, replayed: true },
        } };
      }

      try {
        const replay = await replayCreate();
        if (replay !== null) return replay;

        const authorized = await input.authorizeVersionUse(ctx, createInput.systemVersionId);
        if (!authorized.ok) return { ok: false, error: errors.not_found() };
        const extensionCheck = await authorizeExtensions(ctx, authorized.value.systemId, extensions);
        if (extensionCheck !== null) return { ok: false, error: extensionCheck };

        const resolved = await input.runtime.resolve({
          versionId: authorized.value.versionId,
          extensions,
          entityId: createInput.entityDefinitionId,
          intent:
            {
              kind: "initialize", standalone: true,
              ...(createInput.initialValues === undefined ? {} : { values: createInput.initialValues }),
              ...(createInput.presetId === undefined ? {} : { preset: createInput.presetId }),
            },
        });
        if (!resolved.ok) return { ok: false, error: mapRuntimeError(resolved.error) };

        const characterId = newId();
        const executionId = newExecutionId();
        const createdAt = now();
        const replayExpiresAt = new Date(createdAt.getTime() + REPLAY_TTL_MS);

        const provisionalRecord: CharacterRecord = {
          characterId,
          ownerId: ctx.actorId,
          campaignId: null,
          placementGeneration: 1,
          returnOwnerId: null,
          systemVersionId: resolved.value.versionId,
          extensions,
          entityDefinitionId: createInput.entityDefinitionId,
          name: createInput.name,
          revision: 1,
          state: resolved.value.state,
          visibility: "owner_only",
          lifecycle: "active",
          archivedAt: null,
          createdAt,
          updatedAt: createdAt,
        };

        const view = toView(
          provisionalRecord,
          {
            derivedValues: resolved.value.derivedValues,
            validations: resolved.value.validations,
            projection: resolved.value.projection,
            packageChecksum: resolved.value.packageChecksum,
            changedDefinitionIds: [],
          },
          {
            baseRevision: null,
            commandExecutionId: executionId,
            replayExpiresAt: replayExpiresAt.toISOString(),
            replayed: false,
          },
        );

        const record = await repo.createCharacterTx({
          character: {
            characterId,
            ownerId: ctx.actorId,
            systemVersionId: resolved.value.versionId,
            extensions,
            entityDefinitionId: createInput.entityDefinitionId,
            name: createInput.name,
            state: resolved.value.state,
            createdAt,
          },
          execution: {
            executionId,
            actorId: ctx.actorId,
            commandKind: CREATE_COMMAND_KIND,
            idempotencyKey: createInput.idempotencyKey,
            inputHash,
            resultJson: serializeView(view),
            expiresAt: replayExpiresAt,
          },
          activity: {
            kind: "character_created",
            payloadJson: { entityDefinitionId: createInput.entityDefinitionId },
            requestId: ctx.requestId,
          },
          audit: {
            actorId: ctx.actorId,
            kind: "character_created",
            summary: "Character created",
            requestId: ctx.requestId,
          },
        });

        return {
          ok: true,
          value: {
            ...view,
            createdAt: record.createdAt,
            updatedAt: record.updatedAt,
          },
        };
      } catch (error) {
        if ((error as { code?: string }).code === "23505") {
          // The loser rolled back its character and can read the winning receipt.
          try {
            const replayed = await replayCreate();
            if (replayed !== null) return replayed;
          } catch (replayError) {
            return unexpected("create", replayError, ctx);
          }
        }
        return unexpected("create", error, ctx);
      }
    },

    async creationOptions(ctx, creationInput) {
      try {
        const authorized = await input.authorizeVersionUse(ctx, creationInput.systemVersionId);
        if (!authorized.ok) return { ok: false, error: errors.not_found() };

        const described = await input.runtime.describeVersion({
          versionId: authorized.value.versionId,
          ...(creationInput.includeFields ? { includeFields: true } : {}),
        });
        if (!described.ok) return { ok: false, error: mapRuntimeError(described.error) };
        if (input.describeCompositionChoices === undefined) return { ok: true, value: described.value };
        const choices = await input.describeCompositionChoices(ctx, { systemId: authorized.value.systemId, pinned: [] });
        if (!choices.ok) return { ok: false, error: errors.internal() };
        const extensions: NonNullable<CharacterCreationOptions["extensions"]> = [];
        for (const choice of choices.value.available) {
          const ref = { extensionId: choice.extensionId, versionId: choice.version.versionId };
          // Only extensions that validate against this base version are offered.
          if (!throwUnexpectedLoadFailure(await loadEffective(authorized.value.versionId, [ref])).ok) continue;
          extensions.push({ ...ref, name: choice.name, semanticVersion: choice.version.semanticVersion });
        }
        return { ok: true, value: { ...described.value, extensions } };
      } catch (error) {
        return unexpected("creationOptions", error, ctx);
      }
    },

    async listCreationVersions(ctx, listInput) {
      try {
        const authorized = await input.listAuthorizedVersions(ctx, listInput);
        if (!authorized.ok) {
          if (authorized.error.code === "bad_request") {
            return { ok: false, error: errors.bad_request(authorized.error.message) };
          }
          return { ok: false, error: errors.internal() };
        }
        return {
          ok: true,
          value: { versions: authorized.value.versions, nextCursor: authorized.value.nextCursor },
        };
      } catch (error) {
        return unexpected("listCreationVersions", error, ctx);
      }
    },

    async list(ctx, listInput) {
      try {
        const limit = Math.trunc(listInput.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_LIMIT) {
          return {
            ok: false,
            error: errors.bad_request(`limit must be an integer from 1 through ${MAX_PAGE_LIMIT}.`),
          };
        }
        const cursor = decodeCursor(listInput.cursor);
        if (listInput.cursor !== null && cursor === null) {
          return { ok: false, error: errors.bad_request("cursor is malformed.") };
        }
        const records = await repo.listOwnedCharactersPage(ctx.actorId, { limit: limit + 1, cursor });
        const page = records.slice(0, limit);
        const nextCursor =
          records.length > limit
            ? encodeCursor({ updatedAt: page[page.length - 1]!.updatedAtCursor, characterId: page[page.length - 1]!.characterId })
            : null;
        return {
          ok: true,
          value: { characters: page.map(toSummary), nextCursor },
        };
      } catch (error) {
        return unexpected("list", error, ctx);
      }
    },

    async duplicate(ctx, duplicateInput) {
      try {
        const claimStartedAt = now();
        const claimed = await claimExecution(input.pool, {
          actorId: ctx.actorId,
          commandKind: DUPLICATE_COMMAND_KIND,
          idempotencyKey: duplicateInput.idempotencyKey,
          inputHash: hashInput({
            commandKind: DUPLICATE_COMMAND_KIND,
            characterId: duplicateInput.characterId,
          }),
          newExecutionId,
          now: claimStartedAt,
          leaseMs: LEASE_MS,
          replayTtlMs: REPLAY_TTL_MS,
        });
        if (claimed.status === "mismatch") return { ok: false, error: errors.mismatch() };
        if (claimed.status === "in_progress") return { ok: false, error: errors.inProgress() };
        if (claimed.status === "expired") return { ok: false, error: errors.replayExpired() };
        if (claimed.status === "replay") {
          // I6 Task 5: stored ok outcomes reauthorize the duplicate copy's
          // current scope (an adopted copy denies); stored error outcomes
          // reauthorize the source instead, since they carry no sheet.
          const stored = claimed.resultJson as StoredDuplicateOutcome;
          if (stored.ok) {
            const duplicateId = (stored.value.character as { characterId: CharacterId }).characterId;
            const denial = await authorizeStoredOutcome(ctx, duplicateId, claimed.resultJson, () =>
              errors.notFoundPurge(),
            );
            if (denial !== null) return denial;
          } else {
            const denial = await denyStoredOutcomeUnlessStandaloneOwned(
              ctx,
              duplicateInput.characterId,
              () => errors.notFoundPurge(),
            );
            if (denial !== null) return denial;
          }
          return replayDuplicateOutcome(claimed.resultJson);
        }

        const executionId = claimed.executionId;
        const replayExpiresAt = new Date(claimStartedAt.getTime() + REPLAY_TTL_MS);

        // Owner-only: a foreign id reads as generic not_found (purge) so the
        // response never leaks whether the character exists.
        const source = await repo.openOwnedCharacter(duplicateInput.characterId, ctx.actorId);
        if (source === null) {
          const error = errors.notFoundPurge();
          await repo.finalizeExecutionError({
            executionId,
            resultJson: serializeDuplicateError(error),
            expiresAt: replayExpiresAt,
          });
          return { ok: false, error };
        }
        if (source.lifecycle === "archived") {
          const error = errors.archived();
          await repo.finalizeExecutionError({
            executionId,
            resultJson: serializeDuplicateError(error),
            expiresAt: replayExpiresAt,
          });
          return { ok: false, error };
        }

        const resolved = await input.runtime.resolve({
          versionId: source.systemVersionId,
          extensions: source.extensions,
          entityId: source.entityDefinitionId,
          state: source.state,
          intent: { kind: "observe" },
        });
        if (!resolved.ok) {
          const error = mapRuntimeError(resolved.error);
          if (isFinalizableRuntimeError(resolved.error.code)) {
            await repo.finalizeExecutionError({
              executionId,
              resultJson: serializeDuplicateError(error),
              expiresAt: replayExpiresAt,
            });
          }
          return { ok: false, error };
        }

        const duplicateId = newId();
        const createdAt = now();
        // Detach from the source record: the copy owns its state object.
        const copiedState = structuredClone(source.state);
        const outcome = await repo.duplicateCharacterTx({
          executionId,
          source: { characterId: duplicateInput.characterId, actorId: ctx.actorId, expectedRevision: source.revision },
          duplicate: {
            characterId: duplicateId,
            ownerId: ctx.actorId,
            systemVersionId: source.systemVersionId,
            entityDefinitionId: source.entityDefinitionId,
            name: source.name,
            state: copiedState,
            createdAt,
          },
          activity: {
            kind: "character_duplicated",
            payloadJson: { sourceCharacterId: source.characterId },
            requestId: ctx.requestId,
          },
          audit: {
            kind: "character_duplicated",
            summary: "Character duplicated",
            requestId: ctx.requestId,
          },
          resultExpiresAt: replayExpiresAt,
          buildResult: ({ record, controllers, scope }) => {
            const view = toView(
              record,
              {
                derivedValues: resolved.value.derivedValues,
                validations: resolved.value.validations,
                projection: resolved.value.projection,
                packageChecksum: resolved.value.packageChecksum,
                changedDefinitionIds: [],
              },
              {
                baseRevision: null,
                commandExecutionId: executionId,
                replayExpiresAt: replayExpiresAt.toISOString(),
                replayed: false,
              },
            );
            return { ok: true, value: { scope, character: serializeView(withControllers(view, controllers)) } };
          },
        });

        if (outcome.kind === "already_completed") {
          // The duplicate copy may have been adopted since the claim: recheck
          // placement scope before disclosing the stored sheet. Stored error
          // outcomes reauthorize the source instead, since they carry no sheet.
          const stored = outcome.resultJson as StoredDuplicateOutcome;
          if (stored.ok) {
            const duplicateId = (stored.value.character as { characterId: CharacterId }).characterId;
            const placementDenial = await authorizeStoredOutcome(ctx, duplicateId, outcome.resultJson, () =>
              errors.notFoundPurge(),
            );
            if (placementDenial !== null) return placementDenial;
          } else {
            const sourceDenial = await denyStoredOutcomeUnlessStandaloneOwned(
              ctx,
              duplicateInput.characterId,
              () => errors.notFoundPurge(),
            );
            if (sourceDenial !== null) return sourceDenial;
          }
          return replayDuplicateOutcome(outcome.resultJson);
        }
        if (outcome.kind === "not_found") {
          const error = errors.notFoundPurge();
          await repo.finalizeExecutionError({
            executionId,
            resultJson: serializeDuplicateError(error),
            expiresAt: replayExpiresAt,
          });
          return { ok: false, error };
        }
        if (outcome.kind === "archived") {
          const error = errors.archived();
          await repo.finalizeExecutionError({
            executionId,
            resultJson: serializeDuplicateError(error),
            expiresAt: replayExpiresAt,
          });
          return { ok: false, error };
        }
        if (outcome.kind === "conflict") {
          const error: CharacterError = { code: "conflict", message: "The source character changed. Refresh before duplicating it.", latestRevision: outcome.latestRevision, cacheDisposition: "replace" };
          await repo.finalizeExecutionError({ executionId, resultJson: serializeDuplicateError(error), expiresAt: replayExpiresAt });
          return { ok: false, error };
        }
        const stored = outcome.resultJson as StoredDuplicateOutcome;
        if (!stored.ok) return { ok: false, error: stored.error };
        return { ok: true, value: deserializeView(stored.value.character) };
      } catch (error) {
        return unexpected("duplicate", error, ctx);
      }
    },

    async open(ctx, characterId, access) {
      try {
        const record = await repo.openOwnedCharacter(characterId, ctx.actorId);
        if (record !== null) {
          const resolved = await input.runtime.resolve({
            versionId: record.systemVersionId,
            extensions: record.extensions,
            entityId: record.entityDefinitionId,
            state: record.state,
            intent: { kind: "observe" },
          });
          if (!resolved.ok) return { ok: false, error: mapRuntimeError(resolved.error) };

          const view = toView(
            record,
            {
              derivedValues: resolved.value.derivedValues,
              validations: resolved.value.validations,
              projection: resolved.value.projection,
              packageChecksum: resolved.value.packageChecksum,
              changedDefinitionIds: [],
            },
            {
              baseRevision: record.revision,
              commandExecutionId: newExecutionId(),
              replayExpiresAt: new Date(now().getTime() + REPLAY_TTL_MS).toISOString(),
              replayed: false,
            },
          );
          if (access?.standaloneOnly) {
            const current = await repo.loadCharacterScope(characterId);
            if (current?.ownerId !== ctx.actorId || current.campaignId !== null
              || current.placementGeneration !== record.placementGeneration) {
              return { ok: false, error: errors.not_found() };
            }
          }
          return { ok: true, value: view };
        }

        if (access?.standaloneOnly) return { ok: false, error: errors.not_found() };

        // I6 Task 5 campaign read: active GMs see every attached sheet,
        // active players only sheets they control. The scope lookup stays on
        // the characters table so standalone-only deployments never touch
        // campaign tables here.
        const scope = await repo.loadCharacterScope(characterId);
        if (scope === null || scope.campaignId === null) return { ok: false, error: errors.not_found() };
        const attached = await loadAttachedSnapshot(ctx, characterId);
        if (attached === null) return { ok: false, error: errors.not_found() };

        const attachedRecord = attached.auth.record;
        const resolved = await input.runtime.resolve({
          versionId: attachedRecord.systemVersionId,
          extensions: attachedRecord.extensions,
          entityId: attachedRecord.entityDefinitionId,
          state: attachedRecord.state,
          intent: { kind: "observe" },
        });
        if (!resolved.ok) return { ok: false, error: mapRuntimeError(resolved.error) };

        const view = toView(
          attachedRecord,
          {
            derivedValues: resolved.value.derivedValues,
            validations: resolved.value.validations,
            projection: resolved.value.projection,
            packageChecksum: resolved.value.packageChecksum,
            changedDefinitionIds: [],
          },
          {
            baseRevision: attachedRecord.revision,
            commandExecutionId: newExecutionId(),
            replayExpiresAt: new Date(now().getTime() + REPLAY_TTL_MS).toISOString(),
            replayed: false,
          },
          { controllers: attached.auth.controllers },
        );
        return { ok: true, value: view };
      } catch (error) {
        return unexpected("open", error, ctx);
      }
    },

    async rollOptions(ctx, request) {
      try {
        const snapshot = await loadAttachedSnapshot(ctx, request.characterId);
        if (!snapshot || snapshot.auth.record.lifecycle !== "active" || snapshot.auth.campaign?.status !== "active") {
          return { ok: false, error: errors.not_found() };
        }
        const source = snapshot.auth.record;
        const observed = await input.runtime.resolve({
          versionId: source.systemVersionId, extensions: source.extensions, entityId: source.entityDefinitionId,
          state: source.state, intent: { kind: "observe" },
        });
        if (!observed.ok) return { ok: false, error: mapRuntimeError(observed.error) };
        const action = findProjectedAction(observed.value.projection, request.actionId, request.entryId);
        if (action?.kind !== "action" || (!action.target && !action.respondsTo)) {
          return { ok: false, error: errors.not_found() };
        }
        const options = await repo.loadCampaignRollOptions({
          source, member: toMembershipRecord(snapshot.auth.membership!), includeRolls: action.respondsTo === true,
          ...(action.target ? { targetEntityIds: targetEntityIds(action.target) } : {}),
        });
        return options ? { ok: true, value: options } : { ok: false, error: errors.not_found() };
      } catch (error) {
        return unexpected("rollOptions", error, ctx);
      }
    },
    async readRoll(ctx,rollInput){
      try{
        const owned=await repo.openOwnedCharacter(rollInput.characterId,ctx.actorId);
        const attached=owned?null:await loadAttachedSnapshot(ctx,rollInput.characterId);
        const record=owned??attached?.auth.record;
        if(!record)return {ok:false,error:errors.not_found()};
        const saved=await readPushRoll(input.pool,record.characterId,rollInput.rollId);
        if(!saved||!mayReadPush(saved,ctx.actorId,record,attached?toMembershipRecord(attached.auth.membership!):null))return {ok:false,error:errors.not_found()};
        // Authorization is read again after the roll I/O.
        const current=await repo.openOwnedCharacter(record.characterId,ctx.actorId),live=current?null:await loadAttachedSnapshot(ctx,record.characterId);
        if(!(current??live?.auth.record)||!mayReadPush(saved,ctx.actorId,(current??live!.auth.record),live?toMembershipRecord(live.auth.membership!):null))return {ok:false,error:errors.not_found()};
        return {ok:true,value:saved.roll};
      }catch(error){return unexpected("readRoll",error,ctx);}
    },
    async pushOptions(ctx,optionsInput){
      try{
        const owned=await repo.openOwnedCharacter(optionsInput.characterId,ctx.actorId);
        const attached=owned?null:await loadAttachedSnapshot(ctx,optionsInput.characterId);
        const record=owned??attached?.auth.record;
        if(!record)return {ok:false,error:errors.not_found()};
        const parent=await readPushRoll(input.pool,record.characterId,optionsInput.rollId);
        if(!parent||!mayReadPush(parent,ctx.actorId,record,attached?toMembershipRecord(attached.auth.membership!):null))return {ok:false,error:errors.not_found()};
        let reason:string|null=null;
        if(record.lifecycle!=="active"||(attached&&attached.auth.campaign?.status!=="active"))reason="archived";
        const child=await input.pool.query("SELECT id FROM character_rolls WHERE parent_roll_id=$1 LIMIT 1",[optionsInput.rollId]);
        if(child.rows.length)reason="parent_consumed";
        if(!reason){
          const validated=await input.runtime.resolve({versionId:record.systemVersionId,extensions:record.extensions,entityId:record.entityDefinitionId,state:record.state,intent:{kind:"push",parent:parent.roll,context:parent.context,executionId:optionsInput.rollId,optionsOnly:true}});
          if(!validated.ok){if(validated.error.code!=="push_unavailable")return {ok:false,error:mapRuntimeError(validated.error)};reason=validated.error.pushReason??"invalid_snapshot";}
        }
        const eligible=pushEligibility(parent.context.policy,parent.roll,parent.roll.push!.attempt);
        if(!reason)reason=eligible.reason;
        // Recheck current authorization after package/database I/O.
        const current=await repo.openOwnedCharacter(record.characterId,ctx.actorId);
        const live=current?null:await loadAttachedSnapshot(ctx,record.characterId);
        if(!(current??live?.auth.record)||!mayReadPush(parent,ctx.actorId,(current??live!.auth.record),live?toMembershipRecord(live.auth.membership!):null))return {ok:false,error:errors.not_found()};
        if(live && !canReadRoll({roll:{campaignId:live.auth.record.campaignId!,actorId:parent.principalId,audience:narrowerAudience(parent.roll.audience,live.auth.campaign!.rollAudienceDefault)},membership:toMembershipRecord(live.auth.membership!)}))reason="audience_restricted";
        return {ok:true,value:{canPush:reason===null,reason,eligibleDiceIds:reason===null?eligible.eligibleDiceIds:[],revision:record.revision,nextAttempt:parent.roll.push!.attempt+1,maxAttempts:parent.context.policy.maxAttempts}};
      }catch(error){return unexpected("pushOptions",error,ctx);}
    },
    async apply(ctx, command, access) {
      try {
        if (!Number.isInteger(command.expectedRevision) || command.expectedRevision < 1) {
          return { ok: false, error: errors.bad_request("expectedRevision must be a positive integer.") };
        }
        // I6 Task 8: unknown audiences fail validation before claim and
        // never fall back to a wider audience.
        if (command.kind === "executeAction" && command.audience !== undefined && !isRollAudience(command.audience)) {
          return { ok: false, error: errors.bad_request("audience must be owner_only, gm_only or campaign.") };
        }

        const commandKind = COMMAND_KIND[command.kind];
        const payload =
          command.kind === "setField"
            ? { fieldId: command.fieldId, value: command.value }
            : command.kind === "bumpResource"
              ? { resourceId: command.resourceId, direction: command.direction }
            : command.kind === "adjustResource"
              ? { resourceId: command.resourceId, delta: command.delta }
            : command.kind === "applyRoll"
              ? { resourceId: command.resourceId, rollId: command.rollId, direction: command.direction }
            : command.kind === "setResource"
              ? resourceSetPayload(command)
              : command.kind === "pushRoll"
                ? {parentRollId:command.parentRollId}
              : command.kind === "executeAction"
                ? {
                    actionId: command.actionId,
                    inputs: command.inputs,
                    ...(command.targetCharacterId === undefined ? {} : { targetCharacterId: command.targetCharacterId }),
                    ...(command.respondsTo === undefined ? {} : { respondsTo: command.respondsTo }),
                    ...(command.entryId !== undefined ? { entryId: command.entryId } : {}),
                  }
                : command.kind === "addEntry"
                  ? { entry: command.entry }
                  : command.kind === "removeEntry"
                    ? { entryId: command.entryId }
                    : {
                      entryId: command.entryId,
                      values: command.values,
                      ...(command.slotId === undefined ? {} : { slotId: command.slotId }),
                      ...(command.quantity === undefined ? {} : { quantity: command.quantity }),
                    };
        // I6 Task 8: the requested audience (or its omission) is part of the
        // input hash. The effective default is NOT hashed: an omitted
        // audience replays from the recorded receipt even after the campaign
        // default changes, while a changed explicit audience mismatches.
        const inputHash = hashInput({
          commandKind,
          characterId: command.characterId,
          expectedRevision: command.expectedRevision,
          ...payload,
          ...(access?.physical && { physicalSettlement: access.physical.identity }),
          ...(command.kind === "executeAction"
            ? { audience: command.audience ?? null, entryId: command.entryId ?? null }
            : {}),
        });

        if (access?.standaloneOnly && await repo.openOwnedCharacter(command.characterId, ctx.actorId) === null) {
          return { ok: false, error: errors.not_found() };
        }

        const claimStartedAt = now();
        const claimed = await claimExecution(input.pool, {
          actorId: ctx.actorId,
          commandKind,
          idempotencyKey: command.idempotencyKey,
          inputHash,
          newExecutionId,
          now: claimStartedAt,
          leaseMs: LEASE_MS,
          replayTtlMs: REPLAY_TTL_MS,
        });

        if (claimed.status === "mismatch") return { ok: false, error: errors.mismatch() };
        if (claimed.status === "in_progress") return { ok: false, error: errors.inProgress() };
        if (claimed.status === "expired") return { ok: false, error: errors.replayExpired() };
        if (claimed.status === "replay") {
          const denial = await authorizeStoredOutcome(
            ctx, command.characterId, claimed.resultJson, () => errors.not_found(), access?.standaloneOnly,
          );
          if (denial !== null) return denial;
          return replayStoredOutcome(claimed.resultJson);
        }

        const executionId = claimed.executionId;
        const replayExpiresAt = new Date(claimStartedAt.getTime() + REPLAY_TTL_MS);

        // I6 Task 5: standalone owners keep the existing path; attached
        // sheets compose campaign capabilities (active GM over every sheet,
        // active players over controlled sheets) and commit through the
        // campaign-locked transaction below.
        let attachedCampaignId: string | null = null;
        let resultScope: StoredResultScope = null;
        const snapshot = await repo.openOwnedCharacter(command.characterId, ctx.actorId);
        // I6 Task 5: the resolve source. Standalone commands read the owned
        // snapshot; attached commands read the campaign-authorized record.
        let attachedRecord: CharacterRecord | null = null;
        let pushMembership: MembershipRecord | null = null;
        if (snapshot === null) {
          const scope = await repo.loadCharacterScope(command.characterId);
          if (access?.standaloneOnly || scope === null || scope.campaignId === null) {
            const error = errors.not_found();
            await repo.finalizeExecutionError({
              executionId,
              resultJson: serializeCommandError(error),
              expiresAt: replayExpiresAt,
            });
            return { ok: false, error };
          }
          const attached = await loadAttachedSnapshot(ctx, command.characterId);
          if (attached === null) {
            const error = errors.not_found();
            await repo.finalizeExecutionError({
              executionId,
              resultJson: serializeCommandError(error),
              expiresAt: replayExpiresAt,
            });
            return { ok: false, error };
          }
          resultScope = {
            campaignId: scope.campaignId,
            placementGeneration: attached.auth.record.placementGeneration,
            membershipGeneration: attached.auth.membership!.generation,
            audience: null,
          };
          if (attached.auth.campaign?.status !== "active") {
            const error = campaignArchivedError(attached.auth.record.revision);
            await repo.finalizeExecutionError({
              executionId,
              resultJson: serializeCommandError(error, resultScope),
              expiresAt: replayExpiresAt,
            });
            return { ok: false, error };
          }
          if (attached.auth.record.lifecycle === "archived") {
            const error = errors.archived();
            await repo.finalizeExecutionError({
              executionId,
              resultJson: serializeCommandError(error, resultScope),
              expiresAt: replayExpiresAt,
            });
            return { ok: false, error };
          }
          attachedCampaignId = scope.campaignId;
          attachedRecord = attached.auth.record;
          pushMembership = toMembershipRecord(attached.auth.membership!);
        } else if (snapshot.lifecycle === "archived") {
          const error = errors.archived();
          await repo.finalizeExecutionError({
            executionId,
            resultJson: serializeCommandError(error),
            expiresAt: replayExpiresAt,
          });
          return { ok: false, error };
        }

        // I6 Task 8: standalone actions accept only `owner_only` and retain
        // existing behavior. Attached sheets accept the full vocabulary
        // (resolved to the effective audience inside the transaction).
        if (attachedCampaignId === null && command.kind === "executeAction") {
          const requested = command.audience ?? null;
          const needsCampaign = command.targetCharacterId !== undefined || command.respondsTo !== undefined;
          if (needsCampaign || (requested !== null && requested !== "owner_only")) {
            const error = errors.bad_request(needsCampaign
              ? "Targeted and opposed rolls require a campaign character."
              : "Standalone actions accept only the owner_only audience.");
            await repo.finalizeExecutionError({
              executionId,
              resultJson: serializeCommandError(error),
              expiresAt: replayExpiresAt,
            });
            return { ok: false, error };
          }
        }

        const resolveSource: CharacterRecord = attachedRecord ?? snapshot!;
        if (access?.standaloneOnly && resolveSource.revision !== command.expectedRevision) {
          return await finishCommandTx({
            ctx, outcome: { kind: "conflict", latestRevision: resolveSource.revision },
            characterId: command.characterId, expectedRevision: command.expectedRevision,
            attachedCampaignId, resultScope, executionId, replayExpiresAt,
          });
        }

        // Entry writes validate against the pinned package's slots and templates.
        if (command.kind === "addEntry" || command.kind === "removeEntry" || command.kind === "updateEntryValues") {
          return await applyEntryCommand(
            ctx, command, resolveSource, attachedCampaignId, resultScope, executionId, replayExpiresAt,
            access?.standaloneOnly ?? false,
          );
        }

        let pushParent:StoredPushRoll|null=null;
        if(command.kind==="pushRoll"){
          pushParent=await readPushRoll(input.pool,command.characterId,command.parentRollId);
          if(!pushParent||!mayReadPush(pushParent,ctx.actorId,resolveSource,pushMembership)){
            const error=errors.not_found();await repo.finalizeExecutionError({executionId,resultJson:serializeCommandError(error,resultScope),expiresAt:replayExpiresAt});return {ok:false,error};
          }
        }
        let appliedDelta = 0;
        if (command.kind === "applyRoll") {
          const applied = await loadApplicableRollTotal(command.rollId, resolveSource, ctx.actorId, pushMembership);
          const error = applied === null ? errors.not_found()
            : applied <= 0 ? errors.invalid_value("Only a roll with a positive total can be applied.") : null;
          if (error !== null) {
            await repo.finalizeExecutionError({ executionId, resultJson: serializeCommandError(error, resultScope), expiresAt: replayExpiresAt });
            return { ok: false, error };
          }
          appliedDelta = command.direction === "subtract" ? -applied! : applied!;
        }
        const intent =
          command.kind === "pushRoll"
            ? ({kind:"push",parent:pushParent!.roll,context:pushParent!.context,executionId,physical:access?.physical?.draws} as const)
          : command.kind === "setField"
            ? ({ kind: "set", fieldId: command.fieldId, value: command.value } as const)
            : command.kind === "bumpResource"
              ? ({ kind: "bump", resourceId: command.resourceId, direction: command.direction } as const)
            : command.kind === "adjustResource"
              ? ({ kind: "adjust", resourceId: command.resourceId, delta: command.delta } as const)
            : command.kind === "applyRoll"
              ? ({ kind: "adjust", resourceId: command.resourceId, delta: appliedDelta } as const)
            : command.kind === "setResource"
              ? ({ kind: "setResource", ...resourceSetPayload(command) } as const)
              : ({
                  kind: "action",
                  physical: access?.physical?.draws,
                  actionId: command.actionId,
                  inputs: command.inputs,
                  executionId,
                  ...(command.entryId !== undefined ? { entryId: command.entryId } : {}),
                } as const);

        const selection = command.kind === "executeAction" && (command.targetCharacterId !== undefined || command.respondsTo !== undefined)
          ? {
              ...(command.targetCharacterId === undefined ? {} : { targetCharacterId: command.targetCharacterId }),
              ...(command.respondsTo === undefined ? {} : { respondsTo: command.respondsTo }),
            }
          : null;
        const contextual = selection !== null;
        const makeCommit = (resolved: RuntimeResolution, context?: CampaignRollContext): ApplyCommandInput => {
          const activityKind =
            command.kind === "setField"
              ? "character_field_set"
              : command.kind === "bumpResource"
                ? "character_resource_bumped"
              : command.kind === "adjustResource"
                ? "character_resource_adjusted"
              : command.kind === "applyRoll"
                ? "character_roll_applied"
              : command.kind === "setResource"
                ? "character_resource_set"
                : command.kind==="pushRoll"?"character_roll_pushed":"character_action_executed";
          const changedDefinitionIds = contextual ? [] : resolved.changedDefinitionIds;
          const roll = resolved.roll;
          if(roll&&resolved.pushContext&&!roll.push){
            const policy=resolved.pushContext.policy;
            roll.push={version:"1.0",rollId:executionId,rootRollId:executionId,parentRollId:null,attempt:0,maxAttempts:policy.maxAttempts,rerolledDiceIds:[],faceOutcomes:policy.groups.flatMap(g=>g.reportedFaces.map(face=>({groupId:g.groupId,face,combinedCount:roll.dice.filter(d=>d.kept&&d.groupId===g.groupId&&d.value===face).length,rerolledCount:0})))};
          }
          const nominal = resolved.nominal;

          return {
            executionId,
            characterId: command.characterId,
            actorId: ctx.actorId,
            expectedRevision: command.expectedRevision,
            ...(access?.physical && { precondition: (client: import("pg").PoolClient) =>
              access.physical!.checkCommit(client, executionId, context) }),
            nextState: resolved.state,
            stateChanged: changedDefinitionIds.length > 0,
            roll,
            ...(resolved.pushContext?{pushContext:resolved.pushContext,pushResolutionRevision:resolveSource.revision}:{}),
            activity: {
              kind: activityKind,
              payloadJson: { ...payload, ...(command.kind === "applyRoll" ? { delta: appliedDelta } : {}), changedDefinitionIds },
              requestId: ctx.requestId,
            },
            resultExpiresAt: replayExpiresAt,
            ...(attachedCampaignId === null ? {} : { campaign: { campaignId: attachedCampaignId } }),
            ...(command.kind === "executeAction" ? { rollAudience: { requested: command.audience ?? null } } : {}),
            buildResult: ({ record, controllers, scope, rollAudience, rollId }) => {
              const view = toView(
                record,
                {
                  derivedValues: resolved.derivedValues,
                  validations: resolved.validations,
                  projection: resolved.projection,
                  packageChecksum: resolved.packageChecksum,
                  changedDefinitionIds,
                },
                {
                  baseRevision: command.expectedRevision,
                  commandExecutionId: executionId,
                  replayExpiresAt: replayExpiresAt.toISOString(),
                  replayed: false,
                },
              );
              // I6 Task 8: compose the authorized audience onto the normalized
              // runtime output. The Runtime stamp (`owner_only`) is never
              // authoritative for attached rolls; the transaction-fixed
              // effective audience is. The Runtime itself never queries
              // membership.
              const composedRoll =
                roll === null ? null : { ...roll, audience: rollAudience ?? ("owner_only" as const) };
              return { ok: true, value: { scope, character: serializeView(withControllers(view, controllers)), roll: composedRoll, rollId: rollId ?? null, nominal } };
            },
          };
        };
        const rulesScope = {
          versionId: resolveSource.systemVersionId,
          extensions: resolveSource.extensions,
          entityId: resolveSource.entityDefinitionId,
        };

        let outcome: ApplyCommandOutcome;
        // Design 6.4 (C13): a draw or shuffle resolves under the deck's lock.
        const deckPrepared = !selection && intent.kind === "action" && intent.entryId === undefined
          ? await input.runtime.prepareResolve(rulesScope)
          : null;
        const deckId = deckPrepared?.ok ? deckPrepared.value.deckIdFor(intent.kind === "action" ? intent.actionId : "") : null;
        if (deckPrepared?.ok && deckId !== null && intent.kind === "action") {
          const resolveDeck: DeferredDeckAction["resolve"] = (deck) => {
            const resolved = deckPrepared.value({ state: resolveSource.state, intent: { ...intent, deck } });
            return resolved.ok
              ? { ok: true, value: { ...makeCommit(resolved.value), ...(resolved.value.deck ? { deckState: resolved.value.deck } : {}) } }
              : { ok: false, error: mapRuntimeError(resolved.error), retryable: !isFinalizableRuntimeError(resolved.error.code) };
          };
          outcome = await repo.applyCommandTx({
            executionId,
            characterId: command.characterId,
            actorId: ctx.actorId,
            expectedRevision: command.expectedRevision,
            deck: { deckId },
            source: resolveSource,
            resolve: resolveDeck,
            ...(attachedCampaignId && resultScope
              ? { campaign: { campaignId: attachedCampaignId }, membershipGeneration: resultScope.membershipGeneration }
              : {}),
          });
        } else if (selection && attachedCampaignId && resultScope && intent.kind === "action") {
          // Package loading can use the pool. Complete it before holding a
          // campaign transaction so contention cannot exhaust connections.
          const prepared = await input.runtime.prepareResolve(rulesScope);
          if (!prepared.ok) return { ok: false, error: mapRuntimeError(prepared.error) };
          const observed = prepared.value({ state: resolveSource.state, intent: { kind: "observe" } });
          if (!observed.ok) return { ok: false, error: mapRuntimeError(observed.error) };
          const action = findProjectedAction(observed.value.projection, intent.actionId, intent.entryId);
          // An optional target may be left out; a required one may not, and an action without one takes none.
          if (!action || (action.target === undefined ? Boolean(selection.targetCharacterId) : !action.target.optional && !selection.targetCharacterId)
            || Boolean(action.respondsTo) !== Boolean(selection.respondsTo)) {
            const error = mapRuntimeError({ code: "bad_request", definitionId: intent.actionId, message: "Roll context does not match the action." });
            await repo.finalizeExecutionError({
              executionId, resultJson: serializeCommandError(error, resultScope), expiresAt: replayExpiresAt,
            });
            return { ok: false, error };
          }
          outcome = await repo.applyCommandTx({
            executionId,
            characterId: command.characterId,
            actorId: ctx.actorId,
            expectedRevision: command.expectedRevision,
            campaign: { campaignId: attachedCampaignId },
            selection: { ...selection, ...(action.target ? { targetEntityIds: targetEntityIds(action.target) } : {}) },
            source: resolveSource,
            membershipGeneration: resultScope.membershipGeneration,
            resolve: (campaignRoll: CampaignRollContext) => {
              const resolved = prepared.value({ state: resolveSource.state, intent: { ...intent, campaignRoll } });
              return resolved.ok
                ? { ok: true as const, value: makeCommit(resolved.value, campaignRoll) }
                : {
                    ok: false as const,
                    error: mapRuntimeError(resolved.error),
                    retryable: !isFinalizableRuntimeError(resolved.error.code),
                  };
            },
          });
        } else {
          const resolved = deckPrepared?.ok
            ? deckPrepared.value({ state: resolveSource.state, intent })
            : await input.runtime.resolve({ ...rulesScope, state: resolveSource.state, intent });
          if (!resolved.ok) {
            const error = mapRuntimeError(resolved.error);
            if (isFinalizableRuntimeError(resolved.error.code)) {
              await repo.finalizeExecutionError({
                executionId, resultJson: serializeCommandError(error, resultScope), expiresAt: replayExpiresAt,
              });
            }
            return { ok: false, error };
          }
          outcome = await repo.applyCommandTx(makeCommit(resolved.value));
        }

        return await finishCommandTx({
          ctx,
          outcome,
          characterId: command.characterId,
          expectedRevision: command.expectedRevision,
          attachedCampaignId,
          resultScope,
          standaloneOnly: access?.standaloneOnly ?? false,
          executionId,
          replayExpiresAt,
        });
      } catch (error) {
        return unexpected("apply", error, ctx);
      }
    },
    async listApplicableRolls(ctx, request) {
      try {
        let record = await repo.openOwnedCharacter(request.characterId, ctx.actorId);
        let membership: MembershipRecord | null = null;
        if (record === null) {
          const attached = await loadAttachedSnapshot(ctx, request.characterId);
          if (attached === null) return { ok: false, error: errors.not_found() };
          record = attached.auth.record;
          membership = toMembershipRecord(attached.auth.membership!);
        }
        const { rows } = record.campaignId === null
          ? await input.pool.query<{ id: string; rendered_output: string; total: number }>(
            `SELECT id, rendered_output, total FROM character_rolls
              WHERE character_id = $1 AND scope_campaign_id IS NULL AND total > 0 AND COALESCE(push_attempt, 0) = 0
              ORDER BY occurred_at DESC, id DESC LIMIT 20`, [record.characterId])
          : await input.pool.query<{ id: string; rendered_output: string; total: number }>(
            `SELECT r.id, r.rendered_output, r.total FROM character_rolls r
              WHERE r.scope_campaign_id = $3 AND r.total > 0 AND ${ROLL_VISIBILITY_PREDICATE}
              ORDER BY r.occurred_at DESC, r.id DESC LIMIT 20`,
            [ctx.actorId, membership !== null && isGameMaster(membership), record.campaignId]);
        return { ok: true, value: rows.map((row) => ({ rollId: row.id, output: row.rendered_output, total: Number(row.total) })) };
      } catch (error) {
        return unexpected("listApplicableRolls", error, ctx);
      }
    },
    async readReferenceData(ctx, request) {
      try {
        let versionId: string;
        let extensions: ExtensionRef[] = [];
        if ("versionId" in request) {
          const authorized = await input.authorizeVersionUse(ctx, request.versionId);
          if (!authorized.ok) return { ok: false, error: errors.not_found() };
          versionId = authorized.value.versionId;
        } else {
          let record = await repo.openOwnedCharacter(request.characterId, ctx.actorId);
          if (record === null) {
            const scope = await repo.loadCharacterScope(request.characterId);
            if (scope === null || scope.campaignId === null) return { ok: false, error: errors.not_found() };
            const attached = await loadAttachedSnapshot(ctx, request.characterId);
            if (attached === null) return { ok: false, error: errors.not_found() };
            record = attached.auth.record;
          }
          versionId = record.systemVersionId;
          extensions = record.extensions;
        }
        const loaded = throwUnexpectedLoadFailure(await loadEffective(versionId, extensions));
        if (!loaded.ok) {
          return loaded.error.code === "invalid_package"
            ? { ok: false, error: mapRuntimeError({ code: "invalid_package", message: "Published package runtime references are invalid." }) }
            : { ok: false, error: errors.internal() };
        }
        const datasets = loaded.value.referenceData;
        if (request.datasetId === undefined) {
          return { ok: true, value: { datasets: datasets.map((dataset) => ({ datasetId: dataset.id, label: dataset.label, records: dataset.records.length })) } };
        }
        const dataset = datasets.find((candidate) => candidate.id === request.datasetId);
        if (dataset === undefined) return { ok: false, error: errors.not_found() };
        return { ok: true, value: { dataset: {
          datasetId: dataset.id, label: dataset.label,
          records: dataset.records.map(({ id, label, values }) => ({ id, label, values: structuredClone(values) })),
        } } };
      } catch (error) {
        return unexpected("readReferenceData", error, ctx);
      }
    },
    async listDecks(ctx, request) {
      try {
        let record = await repo.openOwnedCharacter(request.characterId, ctx.actorId);
        if (record === null) {
          const scope = await repo.loadCharacterScope(request.characterId);
          if (scope === null || scope.campaignId === null) return { ok: false, error: errors.not_found() };
          const attached = await loadAttachedSnapshot(ctx, request.characterId);
          if (attached === null) return { ok: false, error: errors.not_found() };
          record = attached.auth.record;
        }
        const loaded = throwUnexpectedLoadFailure(await loadEffective(record.systemVersionId, record.extensions));
        if (!loaded.ok) {
          return loaded.error.code === "invalid_package"
            ? { ok: false, error: mapRuntimeError({ code: "invalid_package", message: "Published package runtime references are invalid." }) }
            : { ok: false, error: errors.internal() };
        }
        const decks = loaded.value.decks ?? [];
        const stored = decks.length === 0
          ? new Map<string, string[]>()
          : await repo.loadDeckCounts({ campaignId: record.campaignId, characterId: record.characterId });
        return {
          ok: true,
          value: decks.map((deck) => {
            const cards = new Set(loaded.value.referenceData.find(dataset => dataset.id === deck.datasetId)?.records.map(card => card.id));
            const remaining = stored.get(deck.id);
            return {
              deckId: deck.id,
              label: deck.label,
              total: cards.size,
              remaining: remaining === undefined ? cards.size : remaining.filter(id => cards.has(id)).length,
            };
          }),
        };
      } catch (error) {
        return unexpected("listDecks", error, ctx);
      }
    },
    async listEntryTemplates(ctx, input): Promise<CharacterResult<EntryTemplateSummary[]>> {
      try {
        // Authorized exactly like open(): standalone owners read their own
        // sheet; attached sheets compose the campaign capability. Reads stay
        // available on archived sheets and archived campaigns.
        const snapshot = await repo.openOwnedCharacter(input.characterId, ctx.actorId);
        let record: CharacterRecord | null = snapshot;
        if (record === null) {
          const scope = await repo.loadCharacterScope(input.characterId);
          if (scope === null || scope.campaignId === null) return { ok: false, error: errors.not_found() };
          const attached = await loadAttachedSnapshot(ctx, input.characterId);
          if (attached === null) return { ok: false, error: errors.not_found() };
          record = attached.auth.record;
        }
        // Read path: no execution was claimed, so nothing is finalized.
        const loaded = throwUnexpectedLoadFailure(await loadEffective(record.systemVersionId, record.extensions));
        if (!loaded.ok) {
          return loaded.error.code === "invalid_package"
            ? { ok: false, error: mapRuntimeError({ code: "invalid_package", message: "Published package runtime references are invalid." }) }
            : { ok: false, error: errors.internal() };
        }
        const packageValue: SystemPackageV1 = loaded.value;
        const extensionNames = new Map<string, string>();
        if (record.extensions.length > 0) {
          const names = await modulePool.query<{ id: string; name: string }>(
            "SELECT id, name FROM systems WHERE id = ANY($1::uuid[])",
            [record.extensions.map((ref) => ref.extensionId)],
          );
          for (const row of names.rows) extensionNames.set(row.id, row.name);
        }
        // Design 6.8: extension templates are listed by plain ID with their extension.
        const systemChoices: EntryTemplateSummary[] = packageValue.templates.map((template) => {
          const key = unqualifiedId(template.id);
          const extensionName = key.origin === null ? undefined : extensionNames.get(key.origin);
          return {
            id: key.id,
            ...(key.origin === null ? {} : {
              extensionId: key.origin,
              ...(extensionName === undefined ? {} : { extensionName }),
              source: { kind: "system" as const, templateId: key.id, extensionId: key.origin },
            }),
            label: template.label,
            kind: template.kind,
            fields: template.fields.map((field) => structuredClone(field)),
            grantedActions: template.grantedActions.map((action) => ({
              id: action.id,
              label: action.label,
              actionKind: action.kind,
              ...campaignRollRequirements(action),
              inputs: action.kind === "roll" ? action.inputs.map((actionInput) => ({ ...actionInput })) : [],
            })),
          };
        });
        const campaignChoices: EntryTemplateSummary[] = [];
        if (record.campaignId !== null && inputCampaignTemplates !== undefined) {
          let cursor: string | null = null;
          do {
            const page = await inputCampaignTemplates.page(modulePool, {campaignId:record.campaignId,limit:100,cursor,scope:{mode:"placeable",readerKey:"character"}});
            for (const template of page.templates) {
              let base:ObjectTemplateV1|undefined;
              if(template.content.base){
                const entity=packageValue.entities.find(e=>e.id===record!.entityDefinitionId);
                const baseRef=template.content.base;
                base=packageValue.templates.find(t=>t.id===baseRef.templateId);
                if(!base || !entity || !validDefaults(base,template.content.defaultValues ?? {}) || baseRef.versionId!==record.systemVersionId || baseRef.packageChecksum!==packageValue.integrity.checksum || !templateApplicable(packageValue,entity,base)) continue;
              }
              campaignChoices.push({id:template.templateId,label:template.content.name,kind:template.kind,
                fields:base?.fields.map(f=>structuredClone(f)) ?? [],
                grantedActions:base?.grantedActions.map(a=>({id:a.id,label:a.label,actionKind:a.kind,...campaignRollRequirements(a),inputs:a.kind==="roll"?a.inputs.map(i=>({...i})):[]})) ?? [],
                source:{kind:"campaign",campaignId:template.campaignId,templateId:template.templateId,templateRevision:template.revision,contentRevision:template.contentRevision},...(template.kind === "item" ? {defaultQuantity:template.content.defaultQuantity ?? 1}: {})});
            }
            cursor=page.nextCursor;
          } while (cursor !== null);
          // Reauthorization after catalog I/O prevents revoked/returned requests disclosing fetched choices.
          const live = await loadAttachedSnapshot(ctx, input.characterId);
          if (live === null || live.auth.record.campaignId !== record.campaignId) return {ok:false,error:errors.not_found()};
        }
        return {ok:true,value:[...systemChoices,...campaignChoices]};
      } catch (error) {
        return unexpected("listEntryTemplates", error, ctx);
      }
    },
    async listVersionOptions(ctx, request) {
      try {
        if (input.listUpgradeTargets === undefined || input.describeVersionChoices === undefined) {
          return { ok: false, error: errors.internal() };
        }
        const record = await repo.openOwnedCharacter(request.characterId, ctx.actorId);
        if (record === null) return { ok: false, error: errors.not_found() };
        const previous = await repo.loadPreviousComposition(record.characterId);
        const described = await input.describeVersionChoices(
          previous === null ? [record.systemVersionId] : [record.systemVersionId, previous.systemVersionId],
        );
        const upgrades = await input.listUpgradeTargets(ctx, record.systemVersionId);
        if (!described.ok || !upgrades.ok) return { ok: false, error: errors.internal() };
        const currentVersion = described.value.find((choice) => choice.versionId === record.systemVersionId);
        if (currentVersion === undefined) return { ok: false, error: errors.internal() };
        const pinned = [...record.extensions, ...(previous?.extensions ?? [])]
          .filter((ref, index, all) => all.findIndex((other) => other.versionId === ref.versionId) === index);
        const choices = input.describeCompositionChoices === undefined
          ? { ok: true as const, value: { pinned: [], available: [] } }
          : await input.describeCompositionChoices(ctx, { systemId: currentVersion.systemId, pinned });
        if (!choices.ok) return { ok: false, error: errors.internal() };
        const extensionsOf = (refs: readonly ExtensionRef[]) => refs.flatMap((ref) => {
          const choice = choices.value.pinned.find((candidate) => candidate.version.versionId === ref.versionId);
          return choice === undefined ? [] : [choice];
        });
        const previousVersion = previous === null
          ? undefined
          : described.value.find((choice) => choice.versionId === previous.systemVersionId);
        return {
          ok: true,
          value: {
            current: { systemVersion: currentVersion, extensions: extensionsOf(sortExtensionRefs(record.extensions)) },
            revertTo: previous === null || previousVersion === undefined
              ? null
              : { systemVersion: previousVersion, extensions: extensionsOf(previous.extensions).map((choice) => ({ ...choice, upgrades: [] })) },
            systemUpgrades: upgrades.value,
            available: choices.value.available.filter((choice) => !record.extensions.some((ref) => ref.extensionId === choice.extensionId)),
          },
        };
      } catch (error) {
        return unexpected("listVersionOptions", error, ctx);
      }
    },

    async checkVersionChange(ctx, request) {
      try {
        const target = parseComposition(request.target);
        if (typeof target === "string") return { ok: false, error: errors.bad_request(target) };
        const record = await repo.openOwnedCharacter(request.characterId, ctx.actorId);
        if (record === null) return { ok: false, error: errors.not_found() };
        const planned = await planVersionChange(ctx, record, target);
        if (!planned.ok) return planned;
        return {
          ok: true,
          value: {
            revision: record.revision,
            direction: planned.value.direction,
            change: planned.value.change,
            report: withoutNextState(planned.value.report),
          },
        };
      } catch (error) {
        return unexpected("checkVersionChange", error, ctx);
      }
    },

    async manage(ctx, command) {
      if (command.kind === "changeVersion") {
        try {
          return await changeVersion(ctx, command);
        } catch (error) {
          return unexpected("changeVersion", error, ctx);
        }
      }
      try {
        if (!Number.isInteger(command.expectedRevision) || command.expectedRevision < 1) {
          return { ok: false, error: errors.bad_request("expectedRevision must be a positive integer.") };
        }
        if (command.kind === "rename" && command.name.trim().length === 0) {
          return { ok: false, error: errors.bad_request("name must not be empty.") };
        }

        const commandKind = MANAGEMENT_COMMAND_KIND[command.kind];
        const payload =
          command.kind === "rename"
            ? { name: command.name }
            : command.kind === "transferOwnership"
              ? { toUserId: command.toUserId }
              : {};
        const inputHash = hashInput({
          commandKind,
          characterId: command.characterId,
          expectedRevision: command.expectedRevision,
          ...payload,
        });

        const claimStartedAt = now();
        const claimed = await claimExecution(input.pool, {
          actorId: ctx.actorId,
          commandKind,
          idempotencyKey: command.idempotencyKey,
          inputHash,
          newExecutionId,
          now: claimStartedAt,
          leaseMs: LEASE_MS,
          replayTtlMs: REPLAY_TTL_MS,
        });

        if (claimed.status === "mismatch") return { ok: false, error: errors.mismatch() };
        if (claimed.status === "in_progress") return { ok: false, error: errors.inProgress() };
        if (claimed.status === "expired") return { ok: false, error: errors.replayExpired() };
        if (claimed.status === "replay") {
          const denial = await authorizeStoredOutcome(ctx, command.characterId, claimed.resultJson, () =>
            errors.notFoundPurge(),
          );
          if (denial !== null) return denial;
          return replayStoredOutcome(claimed.resultJson);
        }

        const executionId = claimed.executionId;
        const replayExpiresAt = new Date(claimStartedAt.getTime() + REPLAY_TTL_MS);

        // I6 Task 5: standalone owners keep the existing path. Attached
        // sheets compose campaign capabilities: transfer out of the campaign
        // is denied, renames admit active controllers and GMs, and
        // archive/recover are GM-only. All denials stay generic.
        let attachedCampaignId: string | null = null;
        let attachedRequireManager = false;
        const snapshot = await repo.openOwnedCharacter(command.characterId, ctx.actorId);
        let resolveSource: CharacterRecord | null = snapshot;
        if (snapshot === null) {
          const scope = await repo.loadCharacterScope(command.characterId);
          if (scope === null || scope.campaignId === null) {
            const error = errors.notFoundPurge();
            await repo.finalizeExecutionError({
              executionId,
              resultJson: serializeCommandError(error),
              expiresAt: replayExpiresAt,
            });
            return { ok: false, error };
          }
          if (command.kind === "transferOwnership") {
            const error = errors.notFoundPurge();
            await repo.finalizeExecutionError({
              executionId,
              resultJson: serializeCommandError(error),
              expiresAt: replayExpiresAt,
            });
            return { ok: false, error };
          }
          const attached = await loadAttachedSnapshot(ctx, command.characterId);
          if (attached === null) {
            const error = errors.notFoundPurge();
            await repo.finalizeExecutionError({
              executionId,
              resultJson: serializeCommandError(error),
              expiresAt: replayExpiresAt,
            });
            return { ok: false, error };
          }
          attachedRequireManager = command.kind === "archive" || command.kind === "recover";
          if (attachedRequireManager && !attached.manager) {
            const error = errors.notFoundPurge();
            await repo.finalizeExecutionError({
              executionId,
              resultJson: serializeCommandError(error),
              expiresAt: replayExpiresAt,
            });
            return { ok: false, error };
          }
          if (attached.auth.campaign?.status !== "active") {
            const error = campaignArchivedError(attached.auth.record.revision);
            await repo.finalizeExecutionError({
              executionId,
              resultJson: serializeCommandError(error),
              expiresAt: replayExpiresAt,
            });
            return { ok: false, error };
          }
          attachedCampaignId = scope.campaignId;
          resolveSource = attached.auth.record;
        }

        // Management commands never mutate character state, so it is safe to resolve the
        // projection from the pre-mutation snapshot (immutable pinned version/package).
        const resolved = await input.runtime.resolve({
          versionId: resolveSource!.systemVersionId,
          extensions: resolveSource!.extensions,
          entityId: resolveSource!.entityDefinitionId,
          state: resolveSource!.state,
          intent: { kind: "observe" },
        });
        if (!resolved.ok) {
          const error = mapRuntimeError(resolved.error);
          if (isFinalizableRuntimeError(resolved.error.code)) {
            await repo.finalizeExecutionError({
              executionId,
              resultJson: serializeCommandError(error),
              expiresAt: replayExpiresAt,
            });
          }
          return { ok: false, error };
        }

        const mutation: ManagementMutation =
          command.kind === "rename"
            ? { kind: "rename", name: command.name }
            : command.kind === "transferOwnership"
              ? { kind: "transferOwnership", toUserId: command.toUserId }
              : command.kind === "archive"
                ? { kind: "archive" }
                : { kind: "recover" };

        const outcome = await repo.applyManagementCommandTx({
          executionId,
          characterId: command.characterId,
          actorId: ctx.actorId,
          expectedRevision: command.expectedRevision,
          mutation,
          activity: {
            kind: MANAGEMENT_ACTIVITY_KIND[command.kind],
            payloadJson: payload,
            requestId: ctx.requestId,
          },
          audit: {
            kind: MANAGEMENT_AUDIT_KIND[command.kind],
            summary: MANAGEMENT_AUDIT_SUMMARY[command.kind],
            requestId: ctx.requestId,
          },
          resultExpiresAt: replayExpiresAt,
          ...(attachedCampaignId === null
            ? {}
            : { campaign: { campaignId: attachedCampaignId, requireManager: attachedRequireManager } }),
          buildResult: ({ record, controllers, scope }) => {
            const view = toView(
              record,
              {
                derivedValues: resolved.value.derivedValues,
                validations: resolved.value.validations,
                projection: resolved.value.projection,
                packageChecksum: resolved.value.packageChecksum,
                changedDefinitionIds: [],
              },
              {
                baseRevision: command.expectedRevision,
                commandExecutionId: executionId,
                replayExpiresAt: replayExpiresAt.toISOString(),
                replayed: false,
              },
            );
            return { ok: true, value: { scope, character: serializeView(withControllers(view, controllers)), roll: null } };
          },
        });

        if (outcome.kind === "already_completed") {
          const placementDenial = await authorizeStoredOutcome(ctx, command.characterId, outcome.resultJson, () =>
            errors.notFoundPurge(),
          );
          if (placementDenial !== null) return placementDenial;
          return replayStoredOutcome(outcome.resultJson);
        }
        if (outcome.kind === "not_found") {
          const error = errors.notFoundPurge();
          await repo.finalizeExecutionError({
            executionId,
            resultJson: serializeCommandError(error),
            expiresAt: replayExpiresAt,
          });
          return { ok: false, error };
        }
        if (outcome.kind === "invalid_target") {
          const error = errors.invalid_value("The destination user does not exist.");
          await repo.finalizeExecutionError({
            executionId,
            resultJson: serializeCommandError(error),
            expiresAt: replayExpiresAt,
          });
          return { ok: false, error };
        }
        if (outcome.kind === "conflict") {
          // I6 Task 5: reauthorize before disclosing conflict details, as in
          // apply above.
          const stillAuthorized = await recheckWriteAccess(ctx, command.characterId, attachedCampaignId);
          if (!stillAuthorized) {
            const error = errors.notFoundPurge();
            await repo.finalizeExecutionError({
              executionId,
              resultJson: serializeCommandError(error),
              expiresAt: replayExpiresAt,
            });
            return { ok: false, error };
          }
          const changedSinceBase = await repo.changedDefinitionIdsSinceRevision(
            command.characterId,
            command.expectedRevision,
            { scopeCampaignId: attachedCampaignId },
          );
          const activityCursor =
            changedSinceBase.latestActivity === null ? null : encodeActivityCursor(changedSinceBase.latestActivity);
          const error = errors.conflict(outcome.latestRevision, changedSinceBase.changedDefinitionIds, activityCursor);
          await repo.finalizeExecutionError({
            executionId,
            resultJson: serializeCommandError(error),
            expiresAt: replayExpiresAt,
          });
          return { ok: false, error };
        }

        const stored = outcome.resultJson as StoredCommandOutcome;
        if (!stored.ok) return { ok: false, error: stored.error };
        const view = deserializeView(stored.value.character);
        return { ok: true, value: { character: view, roll: stored.value.roll, nominal: stored.value.nominal ?? null } };
      } catch (error) {
        return unexpected("manage", error, ctx);
      }
    },
    async listActivity(ctx, listInput) {
      try {
        const limit = Math.trunc(listInput.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_LIMIT) {
          return {
            ok: false,
            error: errors.bad_request(`limit must be an integer from 1 through ${MAX_PAGE_LIMIT}.`),
          };
        }
        const cursor = decodeActivityCursor(listInput.cursor);
        if (listInput.cursor !== null && cursor === null) {
          return { ok: false, error: errors.bad_request("cursor is malformed.") };
        }

        const character = await repo.openOwnedCharacter(listInput.characterId, ctx.actorId);
        // I6 Task 5 history scoping: standalone reads see only unscoped
        // (personal) events, so campaign history on a returned sheet stays
        // inaccessible through personal reads. Attached reads admit active
        // GMs and controllers but only their campaign's events, hiding
        // pre-adoption personal history while attached. Payloads stay
        // minimized; attached `rollId`s additionally honor the roll audience
        // (Task 8 fix): out-of-audience readers keep the event with a nulled
        // rollId, never the correlatable roll UUID.
        let scopeCampaignId: string | null = null;
        let attachedMembership: MembershipRecord | null = null;
        if (character === null) {
          const scope = await repo.loadCharacterScope(listInput.characterId);
          if (scope === null || scope.campaignId === null) {
            return { ok: false, error: errors.notFoundPurge() };
          }
          const attached = await loadAttachedSnapshot(ctx, listInput.characterId);
          if (attached === null) return { ok: false, error: errors.notFoundPurge() };
          scopeCampaignId = scope.campaignId;
          attachedMembership = toMembershipRecord(attached.auth.membership!);
        }

        const rows = await repo.listActivityPage(
          listInput.characterId,
          { limit: limit + 1, cursor },
          { scopeCampaignId },
        );
        const page = rows.slice(0, limit);
        const nextCursor =
          rows.length > limit
            ? encodeActivityCursor({ occurredAtText: page[page.length - 1]!.cursorText, id: page[page.length - 1]!.id })
            : null;

        return {
          ok: true,
          value: {
            events: page.map((row) => ({
              id: row.id,
              characterRevision: row.characterRevision,
              kind: row.kind,
              payload: minimizeActivityPayload(row.kind, row.payloadJson),
              rollId: redactRollIdForReader(row, attachedMembership, scopeCampaignId),
              ...(row.roll !== undefined && redactRollIdForReader(row, attachedMembership, scopeCampaignId) !== null ? {roll:row.roll} : {}),
              requestId: row.requestId,
              occurredAt: row.occurredAt,
            })),
            nextCursor,
          },
        };
      } catch (error) {
        return unexpected("listActivity", error, ctx);
      }
    },
    async exportCharacter(ctx, exportInput) {
      try {
        const record = await repo.openOwnedCharacter(exportInput.characterId, ctx.actorId);
        if (record !== null) {
          const resolved = await input.runtime.resolve({
            versionId: record.systemVersionId,
            extensions: record.extensions,
            entityId: record.entityDefinitionId,
            state: record.state,
            intent: { kind: "observe" },
          });
          if (!resolved.ok) return { ok: false, error: mapRuntimeError(resolved.error) };

          const document = buildCharacterExportDocument(record, resolved.value.packageChecksum);

          await repo.recordAudit({
            characterId: record.characterId,
            actorId: ctx.actorId,
            kind: "character_exported",
            summary: "Character exported",
            requestId: ctx.requestId,
          });

          return { ok: true, value: document };
        }

        // I6 Task 5 campaign export: active GMs export every attached sheet,
        // active players only controlled sheets. The projection carries the
        // current sheet only (empty lineage, no owner/actor/history payload);
        // archived campaigns still permit authorized exports.
        const scope = await repo.loadCharacterScope(exportInput.characterId);
        if (scope === null || scope.campaignId === null) {
          return { ok: false, error: errors.notFoundPurge() };
        }
        const attached = await loadAttachedSnapshot(ctx, exportInput.characterId);
        if (attached === null) return { ok: false, error: errors.notFoundPurge() };

        const attachedRecord = attached.auth.record;
        const resolved = await input.runtime.resolve({
          versionId: attachedRecord.systemVersionId,
          extensions: attachedRecord.extensions,
          entityId: attachedRecord.entityDefinitionId,
          state: attachedRecord.state,
          intent: { kind: "observe" },
        });
        if (!resolved.ok) return { ok: false, error: mapRuntimeError(resolved.error) };

        const document = buildAttachedCharacterExportDocument(attachedRecord, resolved.value.packageChecksum);

        await repo.recordAudit({
          characterId: attachedRecord.characterId,
          actorId: ctx.actorId,
          kind: "character_exported",
          summary: "Character exported",
          requestId: ctx.requestId,
        });

        return { ok: true, value: document };
      } catch (error) {
        return unexpected("exportCharacter", error, ctx);
      }
    },
  };
  if (input.physicalDiceEnabled) characters.physicalRolls = createPhysicalRolls({
    pool: input.pool, runtime: input.runtime, now,
    scope: async (ctx, characterId) => {
      const owned = await repo.openOwnedCharacter(characterId, ctx.actorId);
      if (owned) return { record: owned, member: null, defaultAudience: "owner_only", active: owned.lifecycle === "active" };
      const snapshot = await loadAttachedSnapshot(ctx, characterId);
      if (!snapshot) return null;
      const { record, membership, campaign } = snapshot.auth;
      return {record, member:toMembershipRecord(membership!), defaultAudience:campaign!.rollAudienceDefault,
        active:record.lifecycle === "active" && campaign!.status === "active"};
    },
    pushOptions: (ctx, options) => characters.pushOptions(ctx, options),
    apply: (ctx, command, physical) => characters.apply(ctx, command, {physical}),
  });
  return characters;
}

function encodeActivityCursor(cursor: { occurredAtText: string; id: string }): string {
  const payload = JSON.stringify({ occurredAt: cursor.occurredAtText, id: cursor.id });
  return Buffer.from(payload, "utf8").toString("base64url");
}

function decodeActivityCursor(cursor: string | null): { occurredAtText: string; id: string } | null {
  if (cursor === null) return null;
  try {
    const payload = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      occurredAt: string;
      id: string;
    };
    if (typeof payload.occurredAt !== "string" || typeof payload.id !== "string") return null;
    const parsed = new Date(payload.occurredAt);
    if (Number.isNaN(parsed.getTime())) return null;
    return { occurredAtText: payload.occurredAt, id: payload.id };
  } catch {
    return null;
  }
}

// I6 Task 8: shared roll-audience vocabulary guard. Unknown values fail
// validation and never fall back to a wider audience.
function isRollAudience(value: unknown): value is RollAudience {
  return value === "owner_only" || value === "gm_only" || value === "campaign";
}

// I6 Task 8 fix: character-activity roll-existence redaction. Standalone
// reads (membership null) keep the roll id: only the owner can read them.
// Attached reads apply the roll's audience policy; readers outside the
// audience keep the event (revision/state-change visibility) with rollId
// nulled, never the correlatable roll UUID. Fail closed on missing metadata.
function redactRollIdForReader(
  row: { rollId: string | null; rollActorId: string | null; rollAudience: RollAudience | null },
  membership: MembershipRecord | null,
  scopeCampaignId: string | null,
): string | null {
  if (row.rollId === null) return null;
  if (membership === null || scopeCampaignId === null) return row.rollId;
  if (row.rollActorId === null || row.rollAudience === null) return null;
  const visible = canReadRoll({
    roll: { campaignId: scopeCampaignId, actorId: row.rollActorId, audience: row.rollAudience },
    membership,
  });
  return visible ? row.rollId : null;
}

// Activity pagination must never expose raw state values (or other stored input like action
// inputs), email, external identity, session, or idempotency keys. Only structural identifiers
// needed to interpret "what happened" are retained; the underlying write-side payload (in
// persistence.ts) may include more, but the read-side projection here minimizes it.


function resourceSetPayload(command: CharacterResourceSetCommand): { resourceId: string; current?: number; max?: number } {
  return {
    resourceId: command.resourceId,
    ...(command.current === undefined ? {} : { current: command.current }),
    ...(command.max === undefined ? {} : { max: command.max }),
  };
}

function minimizeActivityPayload(kind: string, payload: unknown): unknown {
  const record = payload as Record<string, unknown> | null | undefined;
  if (record === null || record === undefined || typeof record !== "object") return {};
  switch (kind) {
    case "character_created":
      return { entityDefinitionId: record.entityDefinitionId };
    case "character_field_set":
      return { fieldId: record.fieldId, changedDefinitionIds: record.changedDefinitionIds ?? [] };
    case "character_resource_bumped":
      return {
        resourceId: record.resourceId,
        direction: record.direction,
        changedDefinitionIds: record.changedDefinitionIds ?? [],
      };
    case "character_resource_adjusted":
      return {
        resourceId: record.resourceId,
        delta: record.delta,
        changedDefinitionIds: record.changedDefinitionIds ?? [],
      };
    case "character_roll_applied":
      return {
        resourceId: record.resourceId,
        rollId: record.rollId,
        direction: record.direction,
        delta: record.delta,
        changedDefinitionIds: record.changedDefinitionIds ?? [],
      };
    case "character_resource_set":
      return {
        resourceId: record.resourceId,
        ...(record.current === undefined ? {} : { current: record.current }),
        ...(record.max === undefined ? {} : { max: record.max }),
        changedDefinitionIds: record.changedDefinitionIds ?? [],
      };
    case "character_action_executed":
      return { actionId: record.actionId, changedDefinitionIds: record.changedDefinitionIds ?? [] };
    case "character_renamed":
      return { name: record.name };
    case "character_ownership_transferred":
      return {};
    case "character_archived":
    case "character_recovered":
      return {};
    case "system_version_upgraded":
    case "system_version_reverted":
    case "extension_added":
    case "extension_removed":
    case "extension_upgraded":
      // Version, extension and definition identifiers only; no stored values.
      return {
        fromVersionId: record.fromVersionId,
        toVersionId: record.toVersionId,
        ...(record.from === undefined ? {} : { from: compositionRefsOnly(record.from) }),
        ...(record.to === undefined ? {} : { to: compositionRefsOnly(record.to) }),
        ...(record.change === undefined ? {} : { change: record.change }),
        direction: record.direction,
        updatedEntries: record.updatedEntries,
        addedFields: record.addedFields ?? [],
        droppedFields: record.droppedFields ?? [],
      };
    case "extensions_changed":
      // Issue #60: extension and version identifiers only.
      return { added: extensionRefsOnly(record.added), removed: extensionRefsOnly(record.removed) };
    default:
      return {};
  }
}

function compositionRefsOnly(value: unknown): { systemVersionId: unknown; extensions: Array<{ extensionId: unknown; versionId: unknown }> } {
  const composition = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return { systemVersionId: composition.systemVersionId, extensions: extensionRefsOnly(composition.extensions) };
}

function extensionRefsOnly(value: unknown): Array<{ extensionId: unknown; versionId: unknown }> {
  if (!Array.isArray(value)) return [];
  return value
    .filter((ref): ref is Record<string, unknown> => typeof ref === "object" && ref !== null)
    .map((ref) => ({ extensionId: ref.extensionId, versionId: ref.versionId }));
}

function encodeCursor(cursor: CharacterPageCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeCursor(cursor: string | null): CharacterPageCursor | null {
  if (cursor === null) return null;
  try {
    const payload = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      updatedAt: unknown;
      characterId: unknown;
    };
    if (typeof payload.updatedAt !== "string" || typeof payload.characterId !== "string"
      || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(payload.characterId)
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.(?:\d{3}|\d{6})Z$/.test(payload.updatedAt)) return null;
    const parsed = new Date(payload.updatedAt);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 19) !== payload.updatedAt.slice(0, 19)) return null;
    return { updatedAt: payload.updatedAt, characterId: payload.characterId };
  } catch {
    return null;
  }
}
