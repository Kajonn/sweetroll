export type { SceneLibraryQuery, SceneSummary } from "./scene-library.js";
import { createSceneLibraryCommands, type SceneLibraryCommands } from "./scene-library.js";
import { createProposalCommands, type ProposalCommands } from "./proposals.js";
import { createCampaignItemImages, type CampaignItemImages } from "./item-images.js";
import { createTemplateCommands, type TemplateCommands } from "./templates.js";
import { createCampaignExtensionCommands, type CampaignExtensionCommands } from "./extensions.js";
import { createTemplateRepository } from "./templatePersistence.js";
import { moduleFailures, type ErrorReporter } from "../platform/error-reporting.js";
import {
  applyCampaignVersionPlan,
  loadCampaignComposition,
  loadPreviousCampaignComposition,
  planCampaignVersionChange,
  recordPreviousCampaignComposition,
  writeCampaignExtensions,
} from "./version-change.js";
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
import { sameComposition, type Composition } from "../systems/runtime.js";
import { createEffectivePackageLoader } from "../systems/implementation/runtime/composition-loader.js";
import {
  createPostgresPublishedExtensionLoader,
  createPostgresPublishedPackageLoader,
} from "../systems/implementation/runtime/package-loader.js";
import { randomUUID } from "node:crypto";

import type { Pool, PoolClient } from "pg";

import type { RequestContext } from "../systems/authoring.js";
import { hashInput } from "../systems/implementation/authoring/assess.js";
import type { CampaignLimits } from "../platform/config.js";
import type {
  AdoptCharacterInput,
  AssignControllersInput,
  CampaignPlacement,
  ClaimCharacterInput,
  CreateInCampaignInput,
  PlacedCharacterView,
  PlacementResult,
} from "../characters/campaignPlacement.js";

import {
  createCampaignPersistenceRepository,
  type CampaignPersistenceRepository,
  type CampaignRecord,
  type MembershipRecord,
} from "./persistence.js";
import {
  createContentCommands,
  type ActivityEventView,
  type CampaignExportSnapshot,
  type ContentSummary,
  type ContentView,
  type CreateContentInput,
  type DeleteContentInput,
  type ExportCampaignInput,
  type ListActivityInput,
  type ListActivityResult,
  type ListContentInput,
  type ListContentResult,
  type OpenContentInput,
  type PreviewContentInput,
  type PreviewContentResult,
  type RecoverContentInput,
  type ReplaceGrantsInput,
  type UpdateContentInput,
} from "./content.js";
import {
  createInvitationCommands,
  DEFAULT_INVITATION_RATE_LIMIT,  type ConsumeInvitationInput,
  type InvitationAcceptSuccess,
  type InvitationDeclineSuccess,
  type InvitationIssueReplay,
  type InvitationIssueSuccess,
  type InvitationListItem,
  type InvitationMetadata,
  type InvitationRateLimit,
  type InvitationReview,
  type InvitationRotateReplay,
  type InvitationRotateSuccess,
  type IssueInvitationInput,
  type ListInvitationsInput,
  type ListInvitationsResult,
  type ReviewInvitationInput,
  type RevokeInvitationInput,
  type RotateInvitationInput,
} from "./invitations.js";
import {
  createMediaCommands,
  type DeleteImageInput,
  type MediaFileView,
  type OpenImageInput,
  type OpenImageSuccess,
  type UploadImageInput,
} from "./media.js";
import {
  createSceneCommands,
  type ApplyFogEditInput,
  type CreateSceneInput,
  type FogOp,
  type MoveTokenInput,
  type OpenSceneInput,
  type PlaceTokenInput,
  type RemoveTokenInput,
  type SceneView,
  type TokenRecord,
  type UpdateSceneInput,
} from "./scenes.js";
import {
  createDisplayCommands,
  type DisplayCredentialMetadata,
  type DisplayImageBytes,
  type DisplayProjection,
  type DisplaySceneInput,
  type GetDisplaySceneImageInput,
  type GetDisplayTokenImageInput,
  type ListDisplayCredentialsInput,
  type PairDisplayInput,
  type PairDisplaySuccess,
  type RedeemDisplayCodeInput,
  type RedeemDisplayCodeSuccess,
  type RevokeDisplayInput,
  type RevokeDisplaySuccess,
  type DisplayObserver,
} from "./display.js";
import { createDisplayStreams, type OpenDisplayStreamResult } from "./display-stream.js";
import type { SceneEventHub } from "./scene-events.js";
import {
  authorizeRemoval,
  authorizeRoleChange,
  canChangeLifecycle,
  canManageCampaign,
  canReadCampaign,
  isActiveMember,
  isGameMaster,
} from "./policy.js";

export type { RequestContext };
export type CampaignId = string;
export type UserId = string;

export type CampaignErrorCode =
  | "bad_request"
  | "not_found"
  | "conflict"
  | "idempotency_mismatch"
  | "result_unavailable"
  | "export_too_large"
  | "rate_limited"
  // Preview-as-player: the GM gate on previewContent denies active-member
  // non-GM callers with `forbidden` (HTTP 403), mapped in STATUS_BY_CODE
  // alongside this change. Unknown campaigns, non-member callers and
  // non-member targets keep collapsing to generic not_found.
  | "forbidden"
  // I7b Task 1: campaign image upload validation. Oversized bytes are
  // `too_large` (HTTP 413); magic-byte/sharp/dimension rejections are
  // `unprocessable` (HTTP 422). Mapped in STATUS_BY_CODE alongside this
  // change; no system-package contract is affected.
  | "temporarily_unavailable"
  | "too_large"
  | "unprocessable"
  | "internal";

export type CampaignError = {
  code: CampaignErrorCode;
  message: string;
  latestRevision?: number | null;
};

export type CampaignResult<T> = { ok: true; value: T } | { ok: false; error: CampaignError };

export type CampaignView = {
  presentation?: import("../systems/implementation/package/schema/index.js").SystemPresentation;
  campaignId: CampaignId;
  ownerId: UserId;
  systemVersionId: string;
  title: string;
  description: string;
  status: "active" | "archived";
  revision: number;
  accessRevision: number;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type CampaignSummary = {
  campaignId: CampaignId;
  title: string;
  status: "active" | "archived";
  revision: number;
  accessRevision: number;
  updatedAt: Date;
};

export type MemberView = {
  campaignId: CampaignId;
  userId: UserId;
  role: "owner" | "co_gm" | "player";
  status: "active" | "removed";
  generation: number;
  createdAt: Date;
  updatedAt: Date;
};

export type CreateCampaignInput = {
  systemVersionId: string;
  title: string;
  description?: string;
  idempotencyKey: string;
};

export type OpenCampaignInput = {
  campaignId: CampaignId;
};

export type ListCampaignsInput = {
  limit?: number;
  cursor?: string | null;
};

export type ListCampaignsResult = {
  campaigns: CampaignSummary[];
  nextCursor: string | null;
};

export type UpdateCampaignInput = {
  campaignId: CampaignId;
  title?: string;
  description?: string;
  expectedCampaignRevision: number;
  idempotencyKey: string;
};

export type ArchiveCampaignInput = {
  campaignId: CampaignId;
  expectedCampaignRevision: number;
  idempotencyKey: string;
};

export type RecoverCampaignInput = {
  campaignId: CampaignId;
  expectedCampaignRevision: number;
  idempotencyKey: string;
};

export type ListMembersInput = {
  campaignId: CampaignId;
  limit?: number;
  cursor?: string | null;
};

export type ListMembersResult = {
  members: MemberView[];
  nextCursor: string | null;
};

/**
 * I6 Task 9: attached-character roster read backing
 * `GET /campaigns/{id}/characters`. GMs see every attached sheet; active
 * players see only sheets they control. Summaries carry no Runtime-derived
 * projection: full sheets stay on the existing Characters read paths.
 */
export type ListCampaignCharactersInput = {
  campaignId: CampaignId;
  limit?: number;
  cursor?: string | null;
};

export type CampaignCharacterSummary = {
  characterId: string;
  campaignId: CampaignId;
  name: string;
  entityDefinitionId: string;
  systemVersionId: string;
  revision: number;
  lifecycle: "active" | "archived";
  placementGeneration: number;
  controllers: UserId[];
  updatedAt: Date;
};

export type ListCampaignCharactersResult = {
  characters: CampaignCharacterSummary[];
  nextCursor: string | null;
};

/**
 * R6 claim discovery: the caller's outstanding designations only. Exactly
 * four public fields; never controllers, state, projection, rolls, audit,
 * inventory, placement metadata, or system/version details.
 */
export type ListClaimableCharactersInput = {
  campaignId: CampaignId;
  limit?: number;
  cursor?: string | null;
};

export type ClaimableCharacterSummary = {
  characterId: string;
  name: string;
  revision: number;
  lifecycle: "active" | "archived";
};

export type ListClaimableCharactersResult = {
  characters: ClaimableCharacterSummary[];
  nextCursor: string | null;
};

export type ChangeRoleInput = {
  campaignId: CampaignId;
  userId: UserId;
  role: "co_gm" | "player";
  expectedCampaignRevision: number;
  idempotencyKey: string;
};

export type RemoveMemberInput = {
  campaignId: CampaignId;
  userId: UserId;
  expectedCampaignRevision: number;
  idempotencyKey: string;
};

/**
 * I6 Task 9 fix: module-owned placement transactions. The transport adapter
 * resolves authentication and wire decoding only; these inputs carry
 * everything the owning module needs to resolve the caller's membership
 * generation in-transaction and invoke the injected shared placement.
 * `membershipGeneration` is server-side (resolved in-txn from the
 * membership row), never a wire field.
 */
export type CreateCampaignCharacterInput = Omit<CreateInCampaignInput, "membershipGeneration">;
export type AssignCampaignControllersInput = Omit<AssignControllersInput, "membershipGeneration">;
export type ClaimCampaignCharacterInput = Omit<ClaimCharacterInput, "membershipGeneration">;
export type AdoptCampaignCharacterInput = Omit<AdoptCharacterInput, "membershipGeneration">;

/** Design 6.7/6.8: campaign composition choices (current, revert target, upgrades, extensions). */
export type CampaignVersionOptions = CompositionOptions;
export type { CampaignVersionCheck } from "./version-change.js";
export type ChangeCampaignVersionInput = {
  campaignId: CampaignId;
  target: unknown;
  expectedCampaignRevision: number;
  idempotencyKey: string;
};

export interface Campaigns extends TemplateCommands, ProposalCommands, CampaignItemImages, SceneLibraryCommands, CampaignExtensionCommands {
  listVersionOptions(ctx: RequestContext, input: { campaignId: CampaignId }): Promise<CampaignResult<CampaignVersionOptions>>;
  checkVersionChange(
    ctx: RequestContext,
    input: { campaignId: CampaignId; target: unknown },
  ): Promise<CampaignResult<import("./version-change.js").CampaignVersionCheck>>;
  /** Moves the campaign, every attached character and template base together, or nothing. */
  changeVersion(ctx: RequestContext, input: ChangeCampaignVersionInput): Promise<CampaignResult<CampaignView>>;
  create(ctx: RequestContext, input: CreateCampaignInput): Promise<CampaignResult<CampaignView>>;
  open(ctx: RequestContext, input: OpenCampaignInput): Promise<CampaignResult<CampaignView>>;
  list(ctx: RequestContext, input: ListCampaignsInput): Promise<CampaignResult<ListCampaignsResult>>;
  update(ctx: RequestContext, input: UpdateCampaignInput): Promise<CampaignResult<CampaignView>>;
  archive(ctx: RequestContext, input: ArchiveCampaignInput): Promise<CampaignResult<CampaignView>>;
  recover(ctx: RequestContext, input: RecoverCampaignInput): Promise<CampaignResult<CampaignView>>;
  listMembers(ctx: RequestContext, input: ListMembersInput): Promise<CampaignResult<ListMembersResult>>;
  listCharacters(
    ctx: RequestContext,
    input: ListCampaignCharactersInput,
  ): Promise<CampaignResult<ListCampaignCharactersResult>>;
  listClaimableCharacters(
    ctx: RequestContext,
    input: ListClaimableCharactersInput,
  ): Promise<CampaignResult<ListClaimableCharactersResult>>;
  changeRole(ctx: RequestContext, input: ChangeRoleInput): Promise<CampaignResult<MemberView>>;
  removeMember(ctx: RequestContext, input: RemoveMemberInput): Promise<CampaignResult<MemberView>>;
  /**
   * I6 Task 9 fix: module-owned placement transactions. Each method owns its
   * transaction (BEGIN/COMMIT/ROLLBACK), resolves the caller's active
   * membership generation in-transaction, and invokes the injected shared
   * placement — which keeps campaign-first lock ordering and generation
   * rechecks. Transport never owns placement transactions or policy SQL.
   */
  createCampaignCharacter(
    ctx: RequestContext,
    input: CreateCampaignCharacterInput,
  ): Promise<CampaignResult<PlacedCharacterView>>;
  assignCampaignControllers(
    ctx: RequestContext,
    input: AssignCampaignControllersInput,
  ): Promise<CampaignResult<PlacedCharacterView>>;
  claimCampaignCharacter(
    ctx: RequestContext,
    input: ClaimCampaignCharacterInput,
  ): Promise<CampaignResult<PlacedCharacterView>>;
  adoptCampaignCharacter(
    ctx: RequestContext,
    input: AdoptCampaignCharacterInput,
  ): Promise<CampaignResult<PlacedCharacterView>>;
  issueInvitation(
    ctx: RequestContext,
    input: IssueInvitationInput,
  ): Promise<CampaignResult<InvitationIssueSuccess | InvitationIssueReplay>>;
  listInvitations(
    ctx: RequestContext,
    input: ListInvitationsInput,
  ): Promise<CampaignResult<ListInvitationsResult>>;
  reviewInvitation(
    ctx: RequestContext,
    input: ReviewInvitationInput,
  ): Promise<CampaignResult<InvitationReview>>;
  acceptInvitation(
    ctx: RequestContext,
    input: ConsumeInvitationInput,
  ): Promise<CampaignResult<InvitationAcceptSuccess>>;
  declineInvitation(
    ctx: RequestContext,
    input: ConsumeInvitationInput,
  ): Promise<CampaignResult<InvitationDeclineSuccess>>;
  rotateInvitation(
    ctx: RequestContext,
    input: RotateInvitationInput,
  ): Promise<CampaignResult<InvitationRotateSuccess | InvitationRotateReplay>>;
  revokeInvitation(
    ctx: RequestContext,
    input: RevokeInvitationInput,
  ): Promise<CampaignResult<InvitationMetadata>>;
  createContent(ctx: RequestContext, input: CreateContentInput): Promise<CampaignResult<ContentView>>;
  openContent(ctx: RequestContext, input: OpenContentInput): Promise<CampaignResult<ContentView>>;
  listContent(ctx: RequestContext, input: ListContentInput): Promise<CampaignResult<ListContentResult>>;
  /**
   * Preview-as-player projection over the real content policy. The caller
   * must be an active member (else `not_found`, same as an unknown
   * campaign) and an active GM (active non-GMs get `forbidden`); the target
   * must be an active member (else `not_found`). Read-only: no idempotency
   * keys, no audit.
   */
  previewContent(
    ctx: RequestContext,
    input: PreviewContentInput,
  ): Promise<CampaignResult<PreviewContentResult>>;
  updateContent(ctx: RequestContext, input: UpdateContentInput): Promise<CampaignResult<ContentView>>;
  deleteContent(ctx: RequestContext, input: DeleteContentInput): Promise<CampaignResult<ContentView>>;
  recoverContent(ctx: RequestContext, input: RecoverContentInput): Promise<CampaignResult<ContentView>>;
  replaceGrants(ctx: RequestContext, input: ReplaceGrantsInput): Promise<CampaignResult<ContentView>>;
  listActivity(ctx: RequestContext, input: ListActivityInput): Promise<CampaignResult<ListActivityResult>>;
  exportCampaign(
    ctx: RequestContext,
    input: ExportCampaignInput,
  ): Promise<CampaignResult<CampaignExportSnapshot>>;
  /**
   * I7b Task 1: validated private image storage. GM-only (canManageCampaign,
   * else generic not_found); originals stay on local disk and are never
   * served by a static route.
   */
  uploadImage(ctx: RequestContext, input: UploadImageInput): Promise<CampaignResult<MediaFileView>>;
  deleteImage(ctx: RequestContext, input: DeleteImageInput): Promise<CampaignResult<MediaFileView>>;
  /**
   * I7b Task 4: GM-only original read backing
   * `GET /campaigns/:id/images/:fileId/original`. Outsiders, players,
   * missing rows and rows with missing bytes collapse to generic not_found.
   */
  openImage(ctx: RequestContext, input: OpenImageInput): Promise<CampaignResult<OpenImageSuccess>>;
  /**
   * I7b Task 2: revision-guarded scene, fog and token commands. GM-only
   * (canManageCampaign, else generic not_found); backgrounds and token
   * images must belong to the scene's campaign. Stale
   * `expectedSceneRevision` values conflict with `latestRevision` and write
   * nothing; every mutation is idempotent on its key.
   */
  createScene(ctx: RequestContext, input: CreateSceneInput): Promise<CampaignResult<SceneView>>;
  /**
   * I7b Task 4: GM-only scene read backing `GET /scenes/:sceneId`.
   * GM member of the owning campaign, else generic not_found.
   */
  openScene(ctx: RequestContext, input: OpenSceneInput): Promise<CampaignResult<SceneView>>;
  updateScene(ctx: RequestContext, input: UpdateSceneInput): Promise<CampaignResult<SceneView>>;
  applyFogEdit(ctx: RequestContext, input: ApplyFogEditInput): Promise<CampaignResult<SceneView>>;
  placeToken(ctx: RequestContext, input: PlaceTokenInput): Promise<CampaignResult<SceneView>>;
  moveToken(ctx: RequestContext, input: MoveTokenInput): Promise<CampaignResult<SceneView>>;
  removeToken(ctx: RequestContext, input: RemoveTokenInput): Promise<CampaignResult<SceneView>>;
  /**
   * I7b Task 3: restricted display pairing + redacted projection. `pairDisplay`
   * (GM only) mints a single-use 6-char code (5-min TTL, hash stored);
   * `redeemDisplayCode` (unauthenticated, display-side) consumes the code for
   * a revocable credential; `openDisplayStream` (credential-scoped, no GM
   * session) streams the visible-and-revealed projection, whose map image has
   * fog-concealed pixels removed server-side; `revokeDisplay` (GM only) kills the
   * credential. Unknown/expired/used/revoked credentials collapse to generic
   * `not_found`.
   */
  pairDisplay(ctx: RequestContext, input: PairDisplayInput): Promise<CampaignResult<PairDisplaySuccess>>;
  redeemDisplayCode(input: RedeemDisplayCodeInput): Promise<CampaignResult<RedeemDisplayCodeSuccess>>;
  revokeDisplay(ctx: RequestContext, input: RevokeDisplayInput): Promise<CampaignResult<RevokeDisplaySuccess>>;
  /**
   * I7b Task 4: GM Settings credential list (metadata without secrets) plus
   * the display-credential binary image reads backing the projection's
   * `imageUrl` shapes (`.../image?rev=<imageRevision>` and
   * `.../tokens/:tokenId/image?file=<imageFileId>`).
   */
  listDisplayCredentials(
    ctx: RequestContext,
    input: ListDisplayCredentialsInput,
  ): Promise<CampaignResult<DisplayCredentialMetadata[]>>;
  getDisplaySceneImage(input: GetDisplaySceneImageInput): Promise<CampaignResult<DisplayImageBytes>>;
  getDisplayTokenImage(input: GetDisplayTokenImageInput): Promise<CampaignResult<DisplayImageBytes>>;
  /**
   * Scene streaming: open a credential-scoped live stream of complete scene
   * snapshots for one paired display. Fails with not_found for any
   * credential/scene failure and `unavailable` while change delivery is down.
   */
  openDisplayStream(input: DisplaySceneInput): Promise<OpenDisplayStreamResult>;
  /** Close every open display stream (process shutdown). */
  closeDisplayStreams(): void;
}

export type {
  ActivityEventView,
  ApplyFogEditInput,
  CampaignExportSnapshot,
  ConsumeInvitationInput,
  ContentSummary,
  ContentView,
  CreateContentInput,
  CreateSceneInput,
  DeleteContentInput,
  DeleteImageInput,
  DisplayCredentialMetadata,
  DisplayImageBytes,
  DisplayProjection,
  ExportCampaignInput,
  FogOp,
  DisplaySceneInput,
  GetDisplaySceneImageInput,
  GetDisplayTokenImageInput,
  InvitationAcceptSuccess,
  InvitationDeclineSuccess,
  InvitationIssueReplay,
  InvitationIssueSuccess,
  InvitationListItem,
  InvitationMetadata,
  InvitationRateLimit,
  InvitationReview,
  InvitationRotateReplay,
  InvitationRotateSuccess,
  IssueInvitationInput,
  ListActivityInput,
  ListActivityResult,
  ListContentInput,
  ListContentResult,
  ListDisplayCredentialsInput,
  ListInvitationsInput,
  ListInvitationsResult,
  MediaFileView,
  MoveTokenInput,
  OpenContentInput,
  OpenImageInput,
  OpenImageSuccess,
  OpenSceneInput,
  PairDisplayInput,
  PairDisplaySuccess,
  PlaceTokenInput,
  PreviewContentInput,
  PreviewContentResult,
  RecoverContentInput,
  RedeemDisplayCodeInput,
  RedeemDisplayCodeSuccess,
  RemoveTokenInput,
  ReplaceGrantsInput,
  ReviewInvitationInput,
  RevokeDisplayInput,
  RevokeDisplaySuccess,
  RevokeInvitationInput,
  RotateInvitationInput,
  SceneView,
  TokenRecord,
  UpdateContentInput,
  UpdateSceneInput,
  UploadImageInput,
};

export type CreateCampaignsModuleInput = {
  /** Per-process scene change hub (LISTEN connection). Absent: display streams answer `unavailable`. */
  sceneEvents?: SceneEventHub | null | undefined;
  displayObserver?: DisplayObserver | undefined;
  displayStream?: { heartbeatMs?: number; stallTimeoutMs?: number } | undefined;
  scanImage?: import("../platform/image-processing.js").ImageScanner;
  loadTemplatePackage?: import("../systems/templates.js").PublishedPackageLoader;
  /** Design 6.8; GMs cannot add extensions without it. */
  authorizeExtensionUse?: import("../systems/extensions.js").ExtensionAuthoring["authorizeExtensionUse"];
  /** Design 6.7 version choices; campaign version changes are unavailable without them. */
  listUpgradeTargets?: import("../systems/authoring.js").SystemAuthoring["listUpgradeTargets"];
  describeVersionChoices?: import("../systems/authoring.js").SystemAuthoring["describeVersionChoices"];
  /** Design 6.8 (E5): extension upgrades and names for composition changes. */
  listExtensionUpgradeTargets?: import("../systems/extensions.js").ExtensionAuthoring["listUpgradeTargets"];
  describeCompositionChoices?: import("../systems/extensions.js").ExtensionAuthoring["describeCompositionChoices"];
  pool: Pool;
  limits: CampaignLimits;
  /**
   * I6 Task 4: required character-placement dependency. Member removal runs
   * the adopted-character return through it by default, inside the same
   * transaction, so removal, controller/claim cleanup, detachment and receipt
   * stay all-or-nothing.
   *
   * I6 Task 9 fix: the same shared instance also backs the module-owned
   * placement transactions (create/assign/claim/adopt), so transaction
   * ownership, generation resolution and lock ordering live in the owning
   * module — never in transport. Bootstrap and the test harness inject the
   * single shared placement here.
   */
  charactersPlacement: CampaignPlacement;
  /** Design 11.4: unexpected failures are reported with the request ID. */
  reportError?: ErrorReporter | undefined;
  now?: () => Date;
  newId?: () => string;
  /**
   * Task 6 token generator override (tests use real randomness by default).
   * Must produce 32-byte base64url tokens; only the SHA-256 hash persists.
   */
  newToken?: (() => string) | undefined;
  /**
   * Task 6 adapter-level rate limit for issue/review/consume. No HTTP
   * rate-limit mechanism exists in this slice, so the module bounds attempts
   * per actor in memory.
   */
  invitationRateLimit?: InvitationRateLimit | undefined;
  hooks?: {
    /**
     * Overrides the default Task 4 member return (tests use this to observe
     * the removed row or to prove hook-failure rollback).
     */
    afterMemberRemoved?: MemberRemovalHook;
  };
};

/**
 * Task 4 extension point for departure: runs on the caller's transaction
 * client inside removeMember, after the membership status flips to removed
 * and before audit/receipt rows commit, so character return (Task 4) is
 * all-or-nothing with the removal itself.
 */
export type MemberRemovalHook = (
  client: PoolClient,
  removal: {
    campaignId: CampaignId;
    userId: UserId;
    actorId: UserId;
    requestId: string;
    membership: MemberView;
  },
) => Promise<void>;

const NOT_FOUND_MESSAGE = "The requested campaign does not exist.";
const MISMATCH_MESSAGE = "This idempotency key was already used with different input.";
const RECEIPT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const CREATE_KIND = "campaign_create";
const UPDATE_KIND = "campaign_update";
const ARCHIVE_KIND = "campaign_archive";
const RECOVER_KIND = "campaign_recover";
const CHANGE_ROLE_KIND = "campaign_change_role";
const REMOVE_MEMBER_KIND = "campaign_remove_member";
const CHANGE_VERSION_KIND = "campaign_change_version";

type ListCursor = { createdAt: string; id: string; scope: string };

/**
 * Thrown inside a transaction when the idempotency receipt insert loses a
 * concurrent race after the mutation already ran. Forcing a rollback keeps
 * the spurious row from committing; the caller then replays the winner.
 */
class ReceiptRace extends Error {
  constructor() {
    super("idempotency receipt raced");
  }
}

/**
 * Thrown inside a placement transaction to roll back a non-ok outcome
 * (denial, conflict, idempotency mismatch) without surfacing it as an
 * internal failure. The caller maps the carried error to the wire.
 */
class PlacementRollback extends Error {
  readonly error: CampaignError;
  constructor(error: CampaignError) {
    super("placement outcome rolled back");
    this.error = error;
  }
}

export function createCampaignsModule(input: CreateCampaignsModuleInput): Campaigns {
  const repo: CampaignPersistenceRepository = createCampaignPersistenceRepository(input.pool);
  const limits = input.limits;
  const now = input.now ?? (() => new Date());
  const newId = input.newId ?? (() => randomUUID());
  const hooks = input.hooks;
  const reportError = input.reportError;
  const unexpected = moduleFailures(reportError, "campaigns");

  const errors = {
    bad_request: (message: string): CampaignError => ({ code: "bad_request", message }),
    not_found: (message: string = NOT_FOUND_MESSAGE): CampaignError => ({ code: "not_found", message }),
    mismatch: (): CampaignError => ({ code: "idempotency_mismatch", message: MISMATCH_MESSAGE }),
    result_unavailable: (): CampaignError => ({
      code: "result_unavailable",
      message: "The original result is no longer available.",
    }),
    conflict: (message: string, latestRevision?: number | null): CampaignError => ({
      code: "conflict",
      message,
      ...(latestRevision === undefined ? {} : { latestRevision }),
    }),
    internal: (): CampaignError => ({ code: "internal", message: "An internal error occurred." }),
  };

  function toView(record: CampaignRecord): CampaignView {
    return {
      campaignId: record.campaignId,
      ownerId: record.ownerId,
      systemVersionId: record.systemVersionId,
      title: record.title,
      description: record.description,
      status: record.status,
      revision: record.revision,
      accessRevision: record.accessRevision,
      archivedAt: record.archivedAt,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  function toMemberView(record: MembershipRecord): MemberView {
    return {
      campaignId: record.campaignId,
      userId: record.userId,
      role: record.role,
      status: record.status,
      generation: record.generation,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  function serializeView(view: CampaignView): unknown {
    return {
      ...view,
      archivedAt: view.archivedAt === null ? null : view.archivedAt.toISOString(),
      createdAt: view.createdAt.toISOString(),
      updatedAt: view.updatedAt.toISOString(),
    };
  }

  function deserializeView(stored: unknown): CampaignView {
    const raw = stored as Omit<CampaignView, "archivedAt" | "createdAt" | "updatedAt"> & {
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

  function serializeMember(view: MemberView): unknown {
    return {
      ...view,
      createdAt: view.createdAt.toISOString(),
      updatedAt: view.updatedAt.toISOString(),
    };
  }

  function deserializeMember(stored: unknown): MemberView {
    const raw = stored as Omit<MemberView, "createdAt" | "updatedAt"> & {
      createdAt: string;
      updatedAt: string;
    };
    return { ...raw, createdAt: new Date(raw.createdAt), updatedAt: new Date(raw.updatedAt) };
  }

  function checkIdempotencyKey(key: unknown): CampaignError | null {
    if (typeof key !== "string" || key.length === 0 || key.length > 256) {
      return errors.bad_request("idempotencyKey must be a non-empty string of at most 256 characters.");
    }
    return null;
  }

  function checkTitle(title: unknown): CampaignError | null {
    if (typeof title !== "string" || title.trim().length === 0) {
      return errors.bad_request("title must be a non-empty string.");
    }
    if ([...title].length > limits.maxTitleLength) {
      return errors.bad_request(`title must be at most ${limits.maxTitleLength} characters.`);
    }
    return null;
  }

  function checkDescription(description: unknown): CampaignError | null {
    if (typeof description !== "string") {
      return errors.bad_request("description must be a string.");
    }
    if ([...description].length > limits.maxDescriptionLength) {
      return errors.bad_request(`description must be at most ${limits.maxDescriptionLength} characters.`);
    }
    return null;
  }

  function checkRevision(revision: unknown): CampaignError | null {
    if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 1) {
      return errors.bad_request("expectedCampaignRevision must be a positive integer.");
    }
    return null;
  }

  function checkLimit(limit: number | undefined): { limit: number } | { error: CampaignError } {
    const value = limit === undefined ? limits.pageDefault : limit;
    if (!Number.isInteger(value) || value < 1 || value > limits.pageMax) {
      return {
        error: errors.bad_request(`limit must be an integer from 1 through ${limits.pageMax}.`),
      };
    }
    return { limit: value };
  }

  function decodeCursor(
    raw: string | null | undefined,
    expectedScope: string,
  ): { cursor: ListCursor | null } | { error: CampaignError } {
    if (raw === undefined || raw === null) return { cursor: null };
    try {
      const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<ListCursor>;
      if (
        typeof parsed.createdAt !== "string" ||
        typeof parsed.id !== "string" ||
        typeof parsed.scope !== "string" ||
        Number.isNaN(Date.parse(parsed.createdAt)) ||
        parsed.id.length === 0
      ) {
        return { error: errors.bad_request("cursor is malformed.") };
      }
      // Cursors never cross scopes: a members cursor is bound to its
      // campaign, a campaigns cursor to the actor it was issued to.
      if (parsed.scope !== expectedScope) {
        return { error: errors.bad_request("cursor is not valid for this query.") };
      }
      return { cursor: { createdAt: parsed.createdAt, id: parsed.id, scope: parsed.scope } };
    } catch {
      return { error: errors.bad_request("cursor is malformed.") };
    }
  }

  function encodeCursor(cursor: ListCursor): string {
    return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
  }

  async function withClient<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    // Read-only snapshot: one checked-out connection wrapped in a single
    // READ ONLY transaction so sequential SELECTs share one snapshot
    // instead of per-statement READ-COMMITTED reads.
    const client = await input.pool.connect();
    try {
      await client.query("BEGIN READ ONLY");
      try {
        const value = await work(client);
        await client.query("COMMIT");
        return value;
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          // Preserve the original failure when rollback itself errors.
        }
        throw error;
      }
    } finally {
      client.release();
    }
  }

  const templateCatalog = createTemplateRepository(input.pool);

  const loadEffective = createEffectivePackageLoader({
    loadPackage: createPostgresPublishedPackageLoader(input.pool),
    loadExtensionPackage: createPostgresPublishedExtensionLoader(input.pool),
  });

  function compositionFailure(error: CompositionError): CampaignError {
    switch (error.code) {
      case "invalid_value":
      case "bad_request": return errors.bad_request(error.message);
      case "not_found": return errors.not_found(error.message);
      case "internal": return errors.internal();
    }
  }

  /**
   * Design 6.7/6.8: classify and authorize a composition change outside any
   * transaction (authorizers read through the pool). The command re-reads the
   * composition under the campaign lock and refuses if it moved meanwhile.
   */
  async function prepareCompositionChange(
    ctx: RequestContext,
    campaignId: string,
    target: Composition,
  ): Promise<{ campaign: CampaignRecord; current: Composition; change: CompositionChange } | { failure: CampaignError }> {
    if (input.listUpgradeTargets === undefined || input.loadTemplatePackage === undefined) {
      return { failure: errors.internal() };
    }
    const loaded = await withClient(async (client) => {
      const campaign = await repo.openCampaign(client, campaignId);
      const membership = campaign === null ? null : await repo.loadMembership(client, campaignId, ctx.actorId);
      if (campaign === null || !isGameMaster(membership)) return null;
      const systemId = await client.query<{ system_id: string }>("SELECT system_id FROM system_versions WHERE id = $1", [campaign.systemVersionId]);
      return {
        campaign,
        systemId: systemId.rows[0]?.system_id ?? "",
        current: (await loadCampaignComposition(client, campaign)).composition,
        previous: (await loadPreviousCampaignComposition(client, campaign.campaignId))?.composition ?? null,
      };
    });
    if (loaded === null) return { failure: errors.not_found() };
    const classified = classifyCompositionChange(loaded.current, target, loaded.previous);
    if (!classified.ok) return { failure: compositionFailure(classified.error) };
    const listExtensionUpgrades = input.listExtensionUpgradeTargets;
    const authorizeUse = input.authorizeExtensionUse;
    const allowed = await authorizeCompositionChange(ctx, classified.value, loaded.systemId, {
      listSystemUpgrades: input.listUpgradeTargets,
      listExtensionUpgrades: listExtensionUpgrades ?? (async () => ({ ok: true, value: [] })),
      authorizeExtensionUse: authorizeUse ?? (async () => ({ ok: false, error: { code: "not_found", message: "" } })),
    });
    if (!allowed.ok) return { failure: compositionFailure(allowed.error) };
    return { campaign: loaded.campaign, current: loaded.current, change: classified.value };
  }

  async function withTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await input.pool.connect();
    try {
      await client.query("BEGIN");
      try {
        const value = await work(client);
        await client.query("COMMIT");
        return value;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    } finally {
      client.release();
    }
  }

  async function resolveReplay<T>(options: {
    commandKind: string;
    idempotencyKey: string;
    inputHash: string;
    receipt: { inputHash: string; resultJson: unknown; expiresAt: Date } | null;
    deserialize: (stored: unknown) => T;
    reauthorize: (campaignId: string) => Promise<CampaignError | null>;
  }): Promise<CampaignResult<T>> {
    if (options.receipt === null) return { ok: false, error: errors.internal() };
    if (options.receipt.inputHash !== options.inputHash) return { ok: false, error: errors.mismatch() };
    if (options.receipt.expiresAt.getTime() <= now().getTime()) {
      return { ok: false, error: errors.result_unavailable() };
    }
    const stored = options.receipt.resultJson as { campaignId?: string; value?: unknown };
    if (typeof stored.campaignId === "string") {
      const denial = await options.reauthorize(stored.campaignId);
      if (denial !== null) return { ok: false, error: denial };
    }
    return { ok: true, value: options.deserialize(stored.value) };
  }

  async function reauthorizeMember(
    ctx: RequestContext,
    campaignId: string,
  ): Promise<CampaignError | null> {
    // One read-only transaction for both reads so the campaign row and the
    // caller membership share a consistent snapshot.
    return await withClient(async (client) => {
      const campaign = await repo.openCampaign(client, campaignId);
      const membership =
        campaign === null ? null : await repo.loadMembership(client, campaignId, ctx.actorId);
      if (campaign === null || !canReadCampaign(campaign, membership)) {
        return errors.not_found();
      }
      return null;
    });
  }

  // Task 6 single-use invitations and lost-response recovery. The commands
  // own token randomness (32-byte), hash-only storage, metadata-only replays
  // and campaign-then-invitation locking; the factory only injects shared
  // dependencies here.
  const invitations = createInvitationCommands({
    pool: input.pool,
    repo,
    limits,
    now,
    newId,
    newToken: input.newToken,
    rateLimit: input.invitationRateLimit ?? DEFAULT_INVITATION_RATE_LIMIT,
    reportError,
  });

  // Task 7 content/grants/activity/export. Same shared dependencies; the
  // commands own audience validation, grant atomicity, source-filtered
  // reads and the bounded deterministic export projection.
  const templates = createTemplateCommands({ pool: input.pool, now, newId, maxGrants:limits.maxMembers, ...(input.loadTemplatePackage ? {loadTemplatePackage:input.loadTemplatePackage}:{}), reportError });
  const content = createContentCommands({ pool: input.pool, repo, limits, now, newId, reportError });

  // I7b Task 1: validated private image storage. Same shared dependencies;
  // the commands own magic-byte/sharp validation, disk writes and the
  // metadata rows Tasks 2-4 reference.
  const media = createMediaCommands({ pool: input.pool, repo, now, newId, ...(input.scanImage ? { scanImage: input.scanImage } : {}), reportError });

  // I7b Task 2: revision-guarded scene/fog/token commands. Same shared
  // dependencies; the commands own guard checks, same-campaign pin checks
  // and the JSONB fog/token mutations Tasks 3-4 project and serve.
  const scenes = createSceneCommands({ pool: input.pool, repo, now, newId, reportError });

  // I7b Task 3: display pairing + redacted projection. Same shared
  // dependencies; the commands own code minting (hash-only storage),
  // single-use redeem, credential validation and the sharp redaction
  // composite Tasks 4-5 and 7 serve and poll.
  const display = createDisplayCommands({ pool: input.pool, repo, now, newId, observer: input.displayObserver, reportError });
  const displayStreams = createDisplayStreams({
    hub: input.sceneEvents ?? null,
    loadSnapshot: display.getDisplaySnapshot,
    heartbeatMs: input.displayStream?.heartbeatMs,
    stallTimeoutMs: input.displayStream?.stallTimeoutMs,
  });

  /**
   * I6 Task 9 fix: module-owned placement transaction. Resolves the caller's
   * active membership generation in-transaction (removed members and
   * outsiders collapse to not_found without leaking campaign state), then
   * invokes the placement operation — which keeps campaign-first lock
   * ordering and generation rechecks. Any non-ok placement outcome rolls
   * back: failed attempts leave no pending idempotency rows behind.
   */
  async function runPlacementTransaction(
    ctx: RequestContext,
    campaignId: CampaignId,
    mutate: (
      client: PoolClient,
      mutationCtx: RequestContext,
      membershipGeneration: number,
    ) => Promise<PlacementResult<PlacedCharacterView>>,
  ): Promise<CampaignResult<PlacedCharacterView>> {
    try {
      return await withTransaction(async (client) => {
        const membership = await repo.loadMembership(client, campaignId, ctx.actorId);
        if (!isActiveMember(membership)) {
          throw new PlacementRollback(errors.not_found());
        }
        const result = await mutate(client, ctx, membership.generation);
        if (!result.ok) {
          throw new PlacementRollback(result.error);
        }
        return { ok: true as const, value: result.value };
      });
    } catch (error) {
      if (error instanceof PlacementRollback) {
        return { ok: false, error: error.error };
      }
      return unexpected("placement", error, ctx);
    }
  }

  const extensions = createCampaignExtensionCommands({
    pool: input.pool, repo, now, newId, reportError,
    ...(input.authorizeExtensionUse === undefined ? {} : { authorizeExtensionUse: input.authorizeExtensionUse }),
  });

  return {
    ...templates,
    ...extensions,
    ...createCampaignItemImages({ pool: input.pool, ...(input.scanImage ? { scanImage: input.scanImage } : {}), ...(reportError ? { reportError } : {}) }),
    ...createProposalCommands({ pool: input.pool, now, newId, reportError }),
    issueInvitation: invitations.issueInvitation,
    listInvitations: invitations.listInvitations,
    reviewInvitation: invitations.reviewInvitation,
    acceptInvitation: invitations.acceptInvitation,
    declineInvitation: invitations.declineInvitation,
    rotateInvitation: invitations.rotateInvitation,
    revokeInvitation: invitations.revokeInvitation,
    createContent: content.createContent,
    openContent: content.openContent,
    listContent: content.listContent,
    previewContent: content.previewContent,
    updateContent: content.updateContent,
    deleteContent: content.deleteContent,
    recoverContent: content.recoverContent,
    replaceGrants: content.replaceGrants,
    listActivity: content.listActivity,
    exportCampaign: content.exportCampaign,
    ...createSceneLibraryCommands(input.pool, repo, reportError),
    uploadImage: media.uploadImage,
    deleteImage: media.deleteImage,
    openImage: media.openImage,
    createScene: scenes.createScene,
    openScene: scenes.openScene,
    updateScene: scenes.updateScene,
    applyFogEdit: scenes.applyFogEdit,
    placeToken: scenes.placeToken,
    moveToken: scenes.moveToken,
    removeToken: scenes.removeToken,
    pairDisplay: display.pairDisplay,
    redeemDisplayCode: display.redeemDisplayCode,
    revokeDisplay: display.revokeDisplay,
    listDisplayCredentials: display.listDisplayCredentials,
    getDisplaySceneImage: display.getDisplaySceneImage,
    getDisplayTokenImage: display.getDisplayTokenImage,
    openDisplayStream: displayStreams.open,
    closeDisplayStreams: displayStreams.closeAll,
    async create(ctx, createInput) {
      try {
        const keyError = checkIdempotencyKey(createInput.idempotencyKey);
        if (keyError !== null) return { ok: false, error: keyError };
        const titleError = checkTitle(createInput.title);
        if (titleError !== null) return { ok: false, error: titleError };
        const description = createInput.description ?? "";
        const descriptionError = checkDescription(description);
        if (descriptionError !== null) return { ok: false, error: descriptionError };

        const version = await repo.loadAccessibleVersion(ctx.actorId, createInput.systemVersionId);
        if (version === null) return { ok: false, error: errors.not_found() };

        const inputHash = hashInput({
          systemVersionId: createInput.systemVersionId,
          title: createInput.title,
          description,
        });
        const receiptKey = {
          actorId: ctx.actorId,
          commandKind: CREATE_KIND,
          idempotencyKey: createInput.idempotencyKey,
        };

        // Receipt-first: an exact replay returns the stored value without
        // inserting a second campaign row.
        const preExisting = await repo.loadReceiptWithExpiry(input.pool, receiptKey);
        if (preExisting !== null) {
          return await resolveReplay<CampaignView>({
            commandKind: CREATE_KIND,
            idempotencyKey: createInput.idempotencyKey,
            inputHash,
            receipt: preExisting,
            deserialize: deserializeView,
            reauthorize: (id) => reauthorizeMember(ctx, id),
          });
        }

        const outcome = await withTransaction(async (client) => {
          // Re-check inside the transaction: a concurrent identical request
          // may have committed between the pre-check and our inserts.
          const raced = await repo.loadReceiptWithExpiry(client, receiptKey);
          if (raced !== null) {
            return { committed: false as const, receipt: raced };
          }
          const campaignId = newId();
          const timestamp = now();
          const record = await repo.insertCampaign(client, {
            campaignId,
            ownerId: ctx.actorId,
            systemVersionId: version.versionId,
            title: createInput.title,
            description,
          });
          await repo.insertOwnerMembership(client, campaignId, ctx.actorId);
          await repo.appendAudit(client, {
            campaignId,
            actorId: ctx.actorId,
            kind: "campaign_created",
            summary: "Campaign created",
            requestId: ctx.requestId,
          });
          const value = toView(record);
          const stored = { campaignId, value: serializeView(value), idempotencyKey: createInput.idempotencyKey };
          const inserted = await repo.tryInsertReceipt(client, {
            actorId: ctx.actorId,
            commandKind: CREATE_KIND,
            idempotencyKey: createInput.idempotencyKey,
            inputHash,
            campaignId,
            resultJson: stored,
            expiresAt: new Date(timestamp.getTime() + RECEIPT_TTL_MS),
          });
          if (!inserted) {
            // Lost a concurrent race after mutating: roll back so the
            // spurious row never commits, then replay the winner below.
            throw new ReceiptRace();
          }
          return { committed: true as const, value };
        }).catch(async (error) => {
          if (error instanceof ReceiptRace) {
            const receipt = await repo.loadReceiptWithExpiry(input.pool, receiptKey);
            return { committed: false as const, receipt };
          }
          throw error;
        });

        if (outcome.committed) return { ok: true, value: outcome.value };
        return await resolveReplay<CampaignView>({
          commandKind: CREATE_KIND,
          idempotencyKey: createInput.idempotencyKey,
          inputHash,
          receipt: outcome.receipt,
          deserialize: deserializeView,
          reauthorize: (id) => reauthorizeMember(ctx, id),
        });
      } catch (error) {
        return unexpected("create", error, ctx);
      }
    },

    async open(ctx, openInput) {
      try {
        // Single-client read-only snapshot: campaign identity and caller
        // membership are resolved together in one READ ONLY transaction,
        // never on independently pooled connections.
        const outcome = await withClient(async (client) => {
          const campaign = await repo.openCampaign(client, openInput.campaignId);
          const membership =
            campaign === null
              ? null
              : await repo.loadMembership(client, openInput.campaignId, ctx.actorId);
          const packageValue = campaign !== null && canReadCampaign(campaign, membership)
            ? await input.loadTemplatePackage?.(campaign.systemVersionId, client)
            : null;
          return { campaign, membership, presentation: packageValue?.presentation };
        });
        if (outcome.campaign === null || !canReadCampaign(outcome.campaign, outcome.membership)) {
          return { ok: false, error: errors.not_found() };
        }
        return { ok: true, value: { ...toView(outcome.campaign),
          ...(outcome.presentation === undefined ? {} : { presentation: outcome.presentation }),
        } };
      } catch (error) {
        return unexpected("open", error, ctx);
      }
    },

    async list(ctx, listInput) {
      try {
        const checked = checkLimit(listInput.limit);
        if ("error" in checked) return { ok: false, error: checked.error };
        const decoded = decodeCursor(listInput.cursor, ctx.actorId);
        if ("error" in decoded) return { ok: false, error: decoded.error };
        // Same shared-client read-only snapshot pattern as open/listMembers:
        // the roster page is selected on the checked-out transaction client,
        // never on an independently pooled connection.
        const rows = await withClient((client) =>
          repo.listCampaignsPage(client, ctx.actorId, {
            limit: checked.limit,
            cursorCreatedAt: decoded.cursor?.createdAt ?? null,
            cursorId: decoded.cursor?.id ?? null,
          }),
        );
        const hasMore = rows.length > checked.limit;
        const page = hasMore ? rows.slice(0, checked.limit) : rows;
        const last = page[page.length - 1];
        return {
          ok: true,
          value: {
            campaigns: page.map((record) => ({
              campaignId: record.campaignId,
              title: record.title,
              status: record.status,
              revision: record.revision,
              accessRevision: record.accessRevision,
              updatedAt: record.updatedAt,
            })),
            nextCursor:
              hasMore && last !== undefined
                ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.campaignId, scope: ctx.actorId })
                : null,
          },
        };
      } catch (error) {
        return unexpected("list", error, ctx);
      }
    },

    async update(ctx, updateInput) {
      try {
        const keyError = checkIdempotencyKey(updateInput.idempotencyKey);
        if (keyError !== null) return { ok: false, error: keyError };
        const revisionError = checkRevision(updateInput.expectedCampaignRevision);
        if (revisionError !== null) return { ok: false, error: revisionError };
        if (updateInput.title === undefined && updateInput.description === undefined) {
          return { ok: false, error: errors.bad_request("Nothing to update.") };
        }
        if (updateInput.title !== undefined) {
          const titleError = checkTitle(updateInput.title);
          if (titleError !== null) return { ok: false, error: titleError };
        }
        if (updateInput.description !== undefined) {
          const descriptionError = checkDescription(updateInput.description);
          if (descriptionError !== null) return { ok: false, error: descriptionError };
        }

        const inputHash = hashInput({
          campaignId: updateInput.campaignId,
          title: updateInput.title ?? null,
          description: updateInput.description ?? null,
          expectedCampaignRevision: updateInput.expectedCampaignRevision,
        });
        const receiptKey = {
          actorId: ctx.actorId,
          commandKind: UPDATE_KIND,
          idempotencyKey: updateInput.idempotencyKey,
        };

        // Receipt-first: an exact replay returns the stored value without
        // re-applying the mutation.
        const preExisting = await repo.loadReceiptWithExpiry(input.pool, receiptKey);
        if (preExisting !== null) {
          return await resolveReplay<CampaignView>({
            commandKind: UPDATE_KIND,
            idempotencyKey: updateInput.idempotencyKey,
            inputHash,
            receipt: preExisting,
            deserialize: deserializeView,
            reauthorize: (id) => reauthorizeMember(ctx, id),
          });
        }

        const outcome = await withTransaction(async (client) => {
          const campaign = await repo.lockCampaign(client, updateInput.campaignId);
          const membership =
            campaign === null
              ? null
              : await repo.loadMembership(client, updateInput.campaignId, ctx.actorId);
          // Re-check before any mutation: a waiter behind the row lock must
          // replay instead of re-applying or hitting a revision conflict.
          const raced = await repo.loadReceiptWithExpiry(client, receiptKey);
          if (raced !== null) {
            return { committed: false as const, receipt: raced };
          }
          if (campaign === null || !isActiveMember(membership)) {
            return { committed: false as const, failure: errors.not_found() as CampaignError };
          }
          if (campaign.status !== "active") {
            return {
              committed: false as const,
              failure: errors.conflict("Archived campaigns reject metadata changes until recovered.", campaign.revision),
            };
          }
          if (!canManageCampaign(campaign, membership)) {
            return { committed: false as const, failure: errors.not_found() as CampaignError };
          }
          if (campaign.revision !== updateInput.expectedCampaignRevision) {
            return {
              committed: false as const,
              failure: errors.conflict(
                "The campaign has a newer revision. Retry with the latest revision and a new idempotency key.",
                campaign.revision,
              ),
            };
          }
          const updated = await repo.updateCampaignMetadata(client, {
            campaignId: campaign.campaignId,
            title: updateInput.title ?? campaign.title,
            description: updateInput.description ?? campaign.description,
            expectedRevision: updateInput.expectedCampaignRevision,
            now: now(),
          });
          if (updated === null) {
            return {
              committed: false as const,
              failure: errors.conflict(
                "The campaign has a newer revision. Retry with the latest revision and a new idempotency key.",
                campaign.revision,
              ),
            };
          }
          await repo.appendAudit(client, {
            campaignId: campaign.campaignId,
            actorId: ctx.actorId,
            kind: "campaign_updated",
            summary: "Campaign metadata updated",
            requestId: ctx.requestId,
          });
          const value = toView(updated);
          const stored = {
            campaignId: campaign.campaignId,
            value: serializeView(value),
            idempotencyKey: updateInput.idempotencyKey,
          };
          const inserted = await repo.tryInsertReceipt(client, {
            actorId: ctx.actorId,
            commandKind: UPDATE_KIND,
            idempotencyKey: updateInput.idempotencyKey,
            inputHash,
            campaignId: campaign.campaignId,
            resultJson: stored,
            expiresAt: new Date(now().getTime() + RECEIPT_TTL_MS),
          });
          if (!inserted) {
            // Lost a concurrent race after mutating: roll back so the second
            // application never commits, then replay the winner below.
            throw new ReceiptRace();
          }
          return { committed: true as const, value };
        }).catch(async (error) => {
          if (error instanceof ReceiptRace) {
            const receipt = await repo.loadReceiptWithExpiry(input.pool, receiptKey);
            return { committed: false as const, receipt };
          }
          throw error;
        });

        if ("failure" in outcome) return { ok: false, error: outcome.failure };
        if (outcome.committed) return { ok: true, value: outcome.value };
        return await resolveReplay<CampaignView>({
          commandKind: UPDATE_KIND,
          idempotencyKey: updateInput.idempotencyKey,
          inputHash,
          receipt: outcome.receipt ?? null,
          deserialize: deserializeView,
          reauthorize: (id) => reauthorizeMember(ctx, id),
        });
      } catch (error) {
        return unexpected("update", error, ctx);
      }
    },

    async listVersionOptions(ctx, request) {
      try {
        if (input.listUpgradeTargets === undefined || input.describeVersionChoices === undefined) {
          return { ok: false, error: errors.internal() };
        }
        const loaded = await withTransaction(async (client) => {
          const campaign = await repo.openCampaign(client, request.campaignId);
          const membership = campaign === null ? null : await repo.loadMembership(client, request.campaignId, ctx.actorId);
          if (campaign === null || !isGameMaster(membership)) return null;
          return {
            campaign,
            current: (await loadCampaignComposition(client, campaign)).composition,
            previous: (await loadPreviousCampaignComposition(client, campaign.campaignId))?.composition ?? null,
          };
        });
        if (loaded === null) return { ok: false, error: errors.not_found() };
        const { current, previous } = loaded;
        const described = await input.describeVersionChoices(
          previous === null ? [current.systemVersionId] : [current.systemVersionId, previous.systemVersionId],
        );
        const upgrades = await input.listUpgradeTargets(ctx, current.systemVersionId);
        if (!described.ok || !upgrades.ok) return { ok: false, error: errors.internal() };
        const currentVersion = described.value.find((choice) => choice.versionId === current.systemVersionId);
        if (currentVersion === undefined) return { ok: false, error: errors.internal() };
        const pinned = [...current.extensions, ...(previous?.extensions ?? [])]
          .filter((ref, index, all) => all.findIndex((other) => other.versionId === ref.versionId) === index);
        const choices = input.describeCompositionChoices === undefined
          ? { ok: true as const, value: { pinned: [], available: [] } }
          : await input.describeCompositionChoices(ctx, { systemId: currentVersion.systemId, pinned });
        if (!choices.ok) return { ok: false, error: errors.internal() };
        const extensionsOf = (refs: readonly { versionId: string }[]) => refs.flatMap((ref) => {
          const choice = choices.value.pinned.find((candidate) => candidate.version.versionId === ref.versionId);
          return choice === undefined ? [] : [choice];
        });
        const previousVersion = previous === null
          ? undefined
          : described.value.find((choice) => choice.versionId === previous.systemVersionId);
        return {
          ok: true,
          value: {
            current: { systemVersion: currentVersion, extensions: extensionsOf(current.extensions) },
            revertTo: previous === null || previousVersion === undefined
              ? null
              : { systemVersion: previousVersion, extensions: extensionsOf(previous.extensions).map((choice) => ({ ...choice, upgrades: [] })) },
            systemUpgrades: upgrades.value,
            available: choices.value.available,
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
        const prepared = await prepareCompositionChange(ctx, request.campaignId, target);
        if ("failure" in prepared) return { ok: false, error: prepared.failure };
        const outcome = await withTransaction(async (client) => {
          const campaign = await repo.openCampaign(client, request.campaignId);
          if (campaign === null) return { failure: errors.not_found() };
          const current = (await loadCampaignComposition(client, campaign)).composition;
          if (!sameComposition(current, prepared.current)) {
            return { failure: errors.conflict("The campaign rules changed meanwhile. Check again.", campaign.revision) };
          }
          const plan = await planCampaignVersionChange(client, {
            campaign, current, target, change: prepared.change,
            direction: prepared.change.kind === "revert" ? "revert" : "upgrade",
            loadPackage: input.loadTemplatePackage!, loadEffective, catalog: templateCatalog, lock: false,
          });
          if (plan === null) return { failure: errors.internal() };
          if ("problem" in plan) return { failure: { code: "unprocessable" as const, message: plan.problem } };
          return { value: plan.check };
        });
        if ("failure" in outcome) return { ok: false, error: outcome.failure };
        return { ok: true, value: outcome.value };
      } catch (error) {
        return unexpected("checkVersionChange", error, ctx);
      }
    },

    async changeVersion(ctx, changeInput) {
      try {
        const keyError = checkIdempotencyKey(changeInput.idempotencyKey);
        if (keyError !== null) return { ok: false, error: keyError };
        const revisionError = checkRevision(changeInput.expectedCampaignRevision);
        if (revisionError !== null) return { ok: false, error: revisionError };
        const target = parseComposition(changeInput.target);
        if (typeof target === "string") return { ok: false, error: errors.bad_request(target) };
        const inputHash = hashInput({
          campaignId: changeInput.campaignId,
          target,
          expectedCampaignRevision: changeInput.expectedCampaignRevision,
        });
        const receiptKey = { actorId: ctx.actorId, commandKind: CHANGE_VERSION_KIND, idempotencyKey: changeInput.idempotencyKey };
        const replay = (receipt: { inputHash: string; resultJson: unknown; expiresAt: Date } | null) =>
          resolveReplay<CampaignView>({
            commandKind: CHANGE_VERSION_KIND,
            idempotencyKey: changeInput.idempotencyKey,
            inputHash,
            receipt,
            deserialize: deserializeView,
            reauthorize: (id) => reauthorizeMember(ctx, id),
          });
        const preExisting = await repo.loadReceiptWithExpiry(input.pool, receiptKey);
        if (preExisting !== null) return await replay(preExisting);
        const prepared = await prepareCompositionChange(ctx, changeInput.campaignId, target);
        if ("failure" in prepared) return { ok: false, error: prepared.failure };

        const outcome = await withTransaction(async (client) => {
          // Lock order: campaign, then its characters and templates (as placement does).
          const campaign = await repo.lockCampaign(client, changeInput.campaignId);
          const membership = campaign === null ? null : await repo.loadMembership(client, changeInput.campaignId, ctx.actorId);
          const raced = await repo.loadReceiptWithExpiry(client, receiptKey);
          if (raced !== null) return { committed: false as const, receipt: raced };
          if (campaign === null || !isGameMaster(membership)) {
            return { committed: false as const, failure: errors.not_found() as CampaignError };
          }
          if (campaign.status !== "active") {
            return { committed: false as const, failure: errors.conflict("Recover the campaign before changing its rules version.", campaign.revision) };
          }
          if (campaign.revision !== changeInput.expectedCampaignRevision) {
            return {
              committed: false as const,
              failure: errors.conflict("The campaign has a newer revision. Retry with the latest revision and a new idempotency key.", campaign.revision),
            };
          }
          const currentState = await loadCampaignComposition(client, campaign);
          const current = currentState.composition;
          if (!sameComposition(current, prepared.current)) {
            return { committed: false as const, failure: errors.conflict("The campaign rules changed meanwhile. Check again.", campaign.revision) };
          }
          const change = prepared.change;
          const direction = { value: change.kind === "revert" ? "revert" as const : "upgrade" as const };
          const previousState = change.kind === "revert" ? await loadPreviousCampaignComposition(client, campaign.campaignId) : null;
          const plan = await planCampaignVersionChange(client, {
            campaign, current, target, change, direction: direction.value,
            loadPackage: input.loadTemplatePackage!, loadEffective, catalog: templateCatalog, lock: true,
          });
          if (plan === null) return { committed: false as const, failure: errors.internal() as CampaignError };
          if ("problem" in plan) {
            return { committed: false as const, failure: { code: "unprocessable", message: plan.problem } as CampaignError };
          }
          if (!plan.check.ok) {
            const blocked = plan.check.characters.filter((c) => !c.ok).length + plan.check.templates.filter((t) => !t.ok).length;
            return {
              committed: false as const,
              failure: errors.conflict(
                `The campaign cannot move to these rules: ${blocked} character(s) or template(s) are blocked. Check the change first for every blocker.`,
                campaign.revision,
              ),
            };
          }
          await applyCampaignVersionPlan(client, {
            plan, campaignId: campaign.campaignId, actorId: ctx.actorId, requestId: ctx.requestId, catalog: templateCatalog,
          });
          await writeCampaignExtensions(client, campaign.campaignId, target, previousState?.addedBy ?? currentState.addedBy);
          await recordPreviousCampaignComposition(client, campaign.campaignId, direction.value === "upgrade" ? currentState : null);
          const updated = await repo.updateCampaignVersion(client, {
            campaignId: campaign.campaignId,
            fromVersionId: campaign.systemVersionId,
            toVersionId: target.systemVersionId,
            expectedRevision: changeInput.expectedCampaignRevision,
            now: now(),
          });
          if (updated === null) throw new Error("changeVersion: campaign changed under lock");
          await repo.appendAudit(client, {
            campaignId: campaign.campaignId,
            actorId: ctx.actorId,
            kind: `campaign_${compositionActivityKind(change)}`,
            summary: `Campaign ${compositionActivitySummary(change).toLowerCase()} with ${plan.characters.length} character(s) and ${plan.templates.length} template base(s)`,
            requestId: ctx.requestId,
          });
          await repo.appendActivity(client, {
            eventId: newId(),
            campaignId: campaign.campaignId,
            actorId: ctx.actorId,
            kind: compositionActivityKind(change),
            sourceContentId: null,
            requestId: ctx.requestId,
            occurredAt: now(),
          });
          const value = toView(updated);
          const inserted = await repo.tryInsertReceipt(client, {
            actorId: ctx.actorId,
            commandKind: CHANGE_VERSION_KIND,
            idempotencyKey: changeInput.idempotencyKey,
            inputHash,
            campaignId: campaign.campaignId,
            resultJson: { campaignId: campaign.campaignId, value: serializeView(value), idempotencyKey: changeInput.idempotencyKey },
            expiresAt: new Date(now().getTime() + RECEIPT_TTL_MS),
          });
          if (!inserted) throw new ReceiptRace();
          return { committed: true as const, value };
        }).catch(async (error) => {
          if (error instanceof ReceiptRace) {
            return { committed: false as const, receipt: await repo.loadReceiptWithExpiry(input.pool, receiptKey) };
          }
          throw error;
        });
        if ("failure" in outcome) return { ok: false, error: outcome.failure };
        if (outcome.committed) return { ok: true, value: outcome.value };
        return await replay(outcome.receipt ?? null);
      } catch (error) {
        return unexpected("changeVersion", error, ctx);
      }
    },

    async archive(ctx, archiveInput) {
      try {
        const keyError = checkIdempotencyKey(archiveInput.idempotencyKey);
        if (keyError !== null) return { ok: false, error: keyError };
        const revisionError = checkRevision(archiveInput.expectedCampaignRevision);
        if (revisionError !== null) return { ok: false, error: revisionError };
        const inputHash = hashInput({
          campaignId: archiveInput.campaignId,
          expectedCampaignRevision: archiveInput.expectedCampaignRevision,
        });
        const receiptKey = {
          actorId: ctx.actorId,
          commandKind: ARCHIVE_KIND,
          idempotencyKey: archiveInput.idempotencyKey,
        };

        // Receipt-first: an exact replay returns the stored value without
        // re-applying the mutation.
        const preExisting = await repo.loadReceiptWithExpiry(input.pool, receiptKey);
        if (preExisting !== null) {
          return await resolveReplay<CampaignView>({
            commandKind: ARCHIVE_KIND,
            idempotencyKey: archiveInput.idempotencyKey,
            inputHash,
            receipt: preExisting,
            deserialize: deserializeView,
            reauthorize: (id) => reauthorizeMember(ctx, id),
          });
        }

        const outcome = await withTransaction(async (client) => {
          const campaign = await repo.lockCampaign(client, archiveInput.campaignId);
          const membership =
            campaign === null
              ? null
              : await repo.loadMembership(client, archiveInput.campaignId, ctx.actorId);
          // Re-check before any mutation: a waiter behind the row lock must
          // replay instead of re-applying or hitting a revision conflict.
          const raced = await repo.loadReceiptWithExpiry(client, receiptKey);
          if (raced !== null) {
            return { committed: false as const, receipt: raced };
          }
          if (campaign === null || !isActiveMember(membership)) {
            return { committed: false as const, failure: errors.not_found() as CampaignError };
          }
          if (!canChangeLifecycle(membership)) {
            return { committed: false as const, failure: errors.not_found() as CampaignError };
          }
          if (campaign.status === "archived") {
            return {
              committed: false as const,
              failure: errors.conflict("The campaign is already archived.", campaign.revision),
            };
          }
          if (campaign.revision !== archiveInput.expectedCampaignRevision) {
            return {
              committed: false as const,
              failure: errors.conflict(
                "The campaign has a newer revision. Retry with the latest revision and a new idempotency key.",
                campaign.revision,
              ),
            };
          }
          const updated = await repo.updateCampaignStatus(client, {
            campaignId: campaign.campaignId,
            status: "archived",
            expectedRevision: archiveInput.expectedCampaignRevision,
            now: now(),
          });
          if (updated === null) {
            return {
              committed: false as const,
              failure: errors.conflict(
                "The campaign has a newer revision. Retry with the latest revision and a new idempotency key.",
                campaign.revision,
              ),
            };
          }
          await repo.appendAudit(client, {
            campaignId: campaign.campaignId,
            actorId: ctx.actorId,
            kind: "campaign_archived",
            summary: "Campaign archived",
            requestId: ctx.requestId,
          });
          const value = toView(updated);
          const stored = {
            campaignId: campaign.campaignId,
            value: serializeView(value),
            idempotencyKey: archiveInput.idempotencyKey,
          };
          const inserted = await repo.tryInsertReceipt(client, {
            actorId: ctx.actorId,
            commandKind: ARCHIVE_KIND,
            idempotencyKey: archiveInput.idempotencyKey,
            inputHash,
            campaignId: campaign.campaignId,
            resultJson: stored,
            expiresAt: new Date(now().getTime() + RECEIPT_TTL_MS),
          });
          if (!inserted) {
            // Lost a concurrent race after mutating: roll back so the second
            // application never commits, then replay the winner below.
            throw new ReceiptRace();
          }
          return { committed: true as const, value };
        }).catch(async (error) => {
          if (error instanceof ReceiptRace) {
            const receipt = await repo.loadReceiptWithExpiry(input.pool, receiptKey);
            return { committed: false as const, receipt };
          }
          throw error;
        });

        if ("failure" in outcome) return { ok: false, error: outcome.failure };
        if (outcome.committed) return { ok: true, value: outcome.value };
        return await resolveReplay<CampaignView>({
          commandKind: ARCHIVE_KIND,
          idempotencyKey: archiveInput.idempotencyKey,
          inputHash,
          receipt: outcome.receipt ?? null,
          deserialize: deserializeView,
          reauthorize: (id) => reauthorizeMember(ctx, id),
        });
      } catch (error) {
        return unexpected("archive", error, ctx);
      }
    },

    async recover(ctx, recoverInput) {
      try {
        const keyError = checkIdempotencyKey(recoverInput.idempotencyKey);
        if (keyError !== null) return { ok: false, error: keyError };
        const revisionError = checkRevision(recoverInput.expectedCampaignRevision);
        if (revisionError !== null) return { ok: false, error: revisionError };
        const inputHash = hashInput({
          campaignId: recoverInput.campaignId,
          expectedCampaignRevision: recoverInput.expectedCampaignRevision,
        });
        const receiptKey = {
          actorId: ctx.actorId,
          commandKind: RECOVER_KIND,
          idempotencyKey: recoverInput.idempotencyKey,
        };

        // Receipt-first: an exact replay returns the stored value without
        // re-applying the mutation.
        const preExisting = await repo.loadReceiptWithExpiry(input.pool, receiptKey);
        if (preExisting !== null) {
          return await resolveReplay<CampaignView>({
            commandKind: RECOVER_KIND,
            idempotencyKey: recoverInput.idempotencyKey,
            inputHash,
            receipt: preExisting,
            deserialize: deserializeView,
            reauthorize: (id) => reauthorizeMember(ctx, id),
          });
        }

        const outcome = await withTransaction(async (client) => {
          const campaign = await repo.lockCampaign(client, recoverInput.campaignId);
          const membership =
            campaign === null
              ? null
              : await repo.loadMembership(client, recoverInput.campaignId, ctx.actorId);
          // Re-check before any mutation: a waiter behind the row lock must
          // replay instead of re-applying or hitting a revision conflict.
          const raced = await repo.loadReceiptWithExpiry(client, receiptKey);
          if (raced !== null) {
            return { committed: false as const, receipt: raced };
          }
          if (campaign === null || !isActiveMember(membership)) {
            return { committed: false as const, failure: errors.not_found() as CampaignError };
          }
          if (!canChangeLifecycle(membership)) {
            return { committed: false as const, failure: errors.not_found() as CampaignError };
          }
          if (campaign.status === "active") {
            return {
              committed: false as const,
              failure: errors.conflict("The campaign is already active.", campaign.revision),
            };
          }
          if (campaign.revision !== recoverInput.expectedCampaignRevision) {
            return {
              committed: false as const,
              failure: errors.conflict(
                "The campaign has a newer revision. Retry with the latest revision and a new idempotency key.",
                campaign.revision,
              ),
            };
          }
          const updated = await repo.updateCampaignStatus(client, {
            campaignId: campaign.campaignId,
            status: "active",
            expectedRevision: recoverInput.expectedCampaignRevision,
            now: now(),
          });
          if (updated === null) {
            return {
              committed: false as const,
              failure: errors.conflict(
                "The campaign has a newer revision. Retry with the latest revision and a new idempotency key.",
                campaign.revision,
              ),
            };
          }
          await repo.appendAudit(client, {
            campaignId: campaign.campaignId,
            actorId: ctx.actorId,
            kind: "campaign_recovered",
            summary: "Campaign recovered",
            requestId: ctx.requestId,
          });
          const value = toView(updated);
          const stored = {
            campaignId: campaign.campaignId,
            value: serializeView(value),
            idempotencyKey: recoverInput.idempotencyKey,
          };
          const inserted = await repo.tryInsertReceipt(client, {
            actorId: ctx.actorId,
            commandKind: RECOVER_KIND,
            idempotencyKey: recoverInput.idempotencyKey,
            inputHash,
            campaignId: campaign.campaignId,
            resultJson: stored,
            expiresAt: new Date(now().getTime() + RECEIPT_TTL_MS),
          });
          if (!inserted) {
            // Lost a concurrent race after mutating: roll back so the second
            // application never commits, then replay the winner below.
            throw new ReceiptRace();
          }
          return { committed: true as const, value };
        }).catch(async (error) => {
          if (error instanceof ReceiptRace) {
            const receipt = await repo.loadReceiptWithExpiry(input.pool, receiptKey);
            return { committed: false as const, receipt };
          }
          throw error;
        });

        if ("failure" in outcome) return { ok: false, error: outcome.failure };
        if (outcome.committed) return { ok: true, value: outcome.value };
        return await resolveReplay<CampaignView>({
          commandKind: RECOVER_KIND,
          idempotencyKey: recoverInput.idempotencyKey,
          inputHash,
          receipt: outcome.receipt ?? null,
          deserialize: deserializeView,
          reauthorize: (id) => reauthorizeMember(ctx, id),
        });
      } catch (error) {
        return unexpected("recover", error, ctx);
      }
    },

    async listMembers(ctx, listInput) {
      try {
        const checked = checkLimit(listInput.limit);
        if ("error" in checked) return { ok: false, error: checked.error };
        const decoded = decodeCursor(listInput.cursor, listInput.campaignId);
        if ("error" in decoded) return { ok: false, error: decoded.error };
        // Authorization precedes pagination on one read-only snapshot: the roster page
        // is selected with the campaign predicate already applied, never by
        // paginating first and filtering unauthorized rows in memory.
        const outcome = await withClient(async (client) => {
          const campaign = await repo.openCampaign(client, listInput.campaignId);
          const membership =
            campaign === null
              ? null
              : await repo.loadMembership(client, listInput.campaignId, ctx.actorId);
          if (campaign === null || !canReadCampaign(campaign, membership)) {
            return { authorized: false as const };
          }
          const rows = await repo.listMembersPage(client, listInput.campaignId, {
            limit: checked.limit,
            cursorCreatedAt: decoded.cursor?.createdAt ?? null,
            cursorUserId: decoded.cursor?.id ?? null,
          });
          return { authorized: true as const, rows };
        });
        if (!outcome.authorized) {
          return { ok: false, error: errors.not_found() };
        }
        const hasMore = outcome.rows.length > checked.limit;
        const page = hasMore ? outcome.rows.slice(0, checked.limit) : outcome.rows;
        const last = page[page.length - 1];
        return {
          ok: true,
          value: {
            members: page.map(toMemberView),
            nextCursor:
              hasMore && last !== undefined
                ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.userId, scope: listInput.campaignId })
                : null,
          },
        };
      } catch (error) {
        return unexpected("listMembers", error, ctx);
      }
    },

    async listCharacters(ctx, listInput) {
      try {
        const checked = checkLimit(listInput.limit);
        if ("error" in checked) return { ok: false, error: checked.error };
        const decoded = decodeCursor(listInput.cursor, listInput.campaignId);
        if ("error" in decoded) return { ok: false, error: decoded.error };
        // Same authorize-before-paginate discipline as listMembers: the caller
        // must actively belong to the campaign, and the page is selected in
        // SQL with the caller capability (GM sees all, players controlled
        // only) already applied.
        const outcome = await withClient(async (client) => {
          const campaign = await repo.openCampaign(client, listInput.campaignId);
          const membership =
            campaign === null
              ? null
              : await repo.loadMembership(client, listInput.campaignId, ctx.actorId);
          if (campaign === null || !canReadCampaign(campaign, membership)) {
            return { authorized: false as const };
          }
          const rows = await repo.listAttachedCharactersPage(client, {
            campaignId: listInput.campaignId,
            actorId: ctx.actorId,
            isGm: isGameMaster(membership),
            limit: checked.limit,
            cursorCreatedAt: decoded.cursor?.createdAt ?? null,
            cursorId: decoded.cursor?.id ?? null,
          });
          return { authorized: true as const, rows };
        });
        if (!outcome.authorized) {
          return { ok: false, error: errors.not_found() };
        }
        const hasMore = outcome.rows.length > checked.limit;
        const page = hasMore ? outcome.rows.slice(0, checked.limit) : outcome.rows;
        const last = page[page.length - 1];
        return {
          ok: true,
          value: {
            characters: page.map((record) => ({
              characterId: record.characterId,
              campaignId: record.campaignId,
              name: record.name,
              entityDefinitionId: record.entityDefinitionId,
              systemVersionId: record.systemVersionId,
              revision: record.revision,
              lifecycle: record.lifecycle,
              placementGeneration: record.placementGeneration,
              controllers: record.controllers,
              updatedAt: record.updatedAt,
            })),
            nextCursor:
              hasMore && last !== undefined
                ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.characterId, scope: listInput.campaignId })
                : null,
          },
        };
      } catch (error) {
        return unexpected("listCharacters", error, ctx);
      }
    },

    async listClaimableCharacters(ctx, listInput) {
      try {
        const checked = checkLimit(listInput.limit);
        if ("error" in checked) return { ok: false, error: checked.error };
        const scope = `${listInput.campaignId}:${ctx.actorId}:claimable-characters`;
        const decoded = decodeCursor(listInput.cursor, scope);
        if ("error" in decoded) return { ok: false, error: decoded.error };
        const outcome = await withClient(async (client) => {
          const campaign = await repo.openCampaign(client, listInput.campaignId);
          const membership =
            campaign === null
              ? null
              : await repo.loadMembership(client, listInput.campaignId, ctx.actorId);
          if (campaign === null || !canReadCampaign(campaign, membership)) {
            return { authorized: false as const };
          }
          const rows = await repo.listClaimableCharactersPage(client, {
            campaignId: listInput.campaignId,
            actorId: ctx.actorId,
            limit: checked.limit,
            cursorCreatedAt: decoded.cursor?.createdAt ?? null,
            cursorId: decoded.cursor?.id ?? null,
          });
          return { authorized: true as const, rows };
        });
        if (!outcome.authorized) {
          return { ok: false, error: errors.not_found() };
        }
        const hasMore = outcome.rows.length > checked.limit;
        const page = hasMore ? outcome.rows.slice(0, checked.limit) : outcome.rows;
        const last = page[page.length - 1];
        return {
          ok: true,
          value: {
            characters: page.map((record) => ({
              characterId: record.characterId,
              name: record.name,
              revision: record.revision,
              lifecycle: record.lifecycle,
            })),
            nextCursor:
              hasMore && last !== undefined
                ? encodeCursor({ createdAt: last.createdAt.toISOString(), id: last.characterId, scope })
                : null,
          },
        };
      } catch (error) {
        return unexpected("listClaimableCharacters", error, ctx);
      }
    },

    async changeRole(ctx, roleInput) {
      try {
        const keyError = checkIdempotencyKey(roleInput.idempotencyKey);
        if (keyError !== null) return { ok: false, error: keyError };
        const revisionError = checkRevision(roleInput.expectedCampaignRevision);
        if (revisionError !== null) return { ok: false, error: revisionError };
        if (roleInput.role !== "co_gm" && roleInput.role !== "player") {
          return { ok: false, error: errors.bad_request("role must be co_gm or player.") };
        }
        const inputHash = hashInput({
          campaignId: roleInput.campaignId,
          userId: roleInput.userId,
          role: roleInput.role,
          expectedCampaignRevision: roleInput.expectedCampaignRevision,
        });
        const receiptKey = {
          actorId: ctx.actorId,
          commandKind: CHANGE_ROLE_KIND,
          idempotencyKey: roleInput.idempotencyKey,
        };

        // Receipt-first: an exact replay returns the stored value without
        // re-applying the mutation.
        const preExisting = await repo.loadReceiptWithExpiry(input.pool, receiptKey);
        if (preExisting !== null) {
          return await resolveReplay<MemberView>({
            commandKind: CHANGE_ROLE_KIND,
            idempotencyKey: roleInput.idempotencyKey,
            inputHash,
            receipt: preExisting,
            deserialize: deserializeMember,
            reauthorize: (id) => reauthorizeMember(ctx, id),
          });
        }

        const outcome = await withTransaction(async (client) => {
          const campaign = await repo.lockCampaign(client, roleInput.campaignId);
          const caller =
            campaign === null ? null : await repo.loadMembership(client, roleInput.campaignId, ctx.actorId);
          const target =
            campaign === null ? null : await repo.loadMembership(client, roleInput.campaignId, roleInput.userId);
          // Re-check before any mutation: a waiter behind the row lock must
          // replay instead of re-applying or hitting a revision conflict.
          const raced = await repo.loadReceiptWithExpiry(client, receiptKey);
          if (raced !== null) {
            return { committed: false as const, receipt: raced };
          }
          if (campaign === null || !isActiveMember(caller)) {
            return { committed: false as const, failure: errors.not_found() as CampaignError };
          }
          if (campaign.status !== "active") {
            return {
              committed: false as const,
              failure: errors.conflict("Archived campaigns reject membership changes until recovered.", campaign.revision),
            };
          }
          const denial = authorizeRoleChange({ caller, target, newRole: roleInput.role });
          if (denial === "not_member" && target === null) {
            return { committed: false as const, failure: errors.not_found() as CampaignError };
          }
          if (denial !== null) {
            return { committed: false as const, failure: mapPolicyDenial(denial, errors) };
          }
          if (campaign.revision !== roleInput.expectedCampaignRevision) {
            return {
              committed: false as const,
              failure: errors.conflict(
                "The campaign has a newer revision. Retry with the latest revision and a new idempotency key.",
                campaign.revision,
              ),
            };
          }
          const bumped = await repo.bumpCampaignRevisionForMembership(client, {
            campaignId: campaign.campaignId,
            expectedRevision: roleInput.expectedCampaignRevision,
            now: now(),
          });
          if (bumped === null) {
            return {
              committed: false as const,
              failure: errors.conflict(
                "The campaign has a newer revision. Retry with the latest revision and a new idempotency key.",
                campaign.revision,
              ),
            };
          }
          const updated = await repo.updateMembership(client, {
            campaignId: campaign.campaignId,
            userId: roleInput.userId,
            role: roleInput.role,
          });
          if (updated === null) {
            return { committed: false as const, failure: errors.internal() as CampaignError };
          }
          await repo.appendAudit(client, {
            campaignId: campaign.campaignId,
            actorId: ctx.actorId,
            kind: "campaign_role_changed",
            summary: "Campaign role changed",
            requestId: ctx.requestId,
          });
          const value = toMemberView(updated);
          const stored = {
            campaignId: campaign.campaignId,
            value: serializeMember(value),
            idempotencyKey: roleInput.idempotencyKey,
          };
          const inserted = await repo.tryInsertReceipt(client, {
            actorId: ctx.actorId,
            commandKind: CHANGE_ROLE_KIND,
            idempotencyKey: roleInput.idempotencyKey,
            inputHash,
            campaignId: campaign.campaignId,
            resultJson: stored,
            expiresAt: new Date(now().getTime() + RECEIPT_TTL_MS),
          });
          if (!inserted) {
            // Lost a concurrent race after mutating: roll back so the second
            // application never commits, then replay the winner below.
            throw new ReceiptRace();
          }
          return { committed: true as const, value };
        }).catch(async (error) => {
          if (error instanceof ReceiptRace) {
            const receipt = await repo.loadReceiptWithExpiry(input.pool, receiptKey);
            return { committed: false as const, receipt };
          }
          throw error;
        });

        if ("failure" in outcome) return { ok: false, error: outcome.failure };
        if (outcome.committed) return { ok: true, value: outcome.value };
        return await resolveReplay<MemberView>({
          commandKind: CHANGE_ROLE_KIND,
          idempotencyKey: roleInput.idempotencyKey,
          inputHash,
          receipt: outcome.receipt ?? null,
          deserialize: deserializeMember,
          reauthorize: (id) => reauthorizeMember(ctx, id),
        });
      } catch (error) {
        return unexpected("changeRole", error, ctx);
      }
    },

    async removeMember(ctx, removeInput) {
      try {
        const keyError = checkIdempotencyKey(removeInput.idempotencyKey);
        if (keyError !== null) return { ok: false, error: keyError };
        const revisionError = checkRevision(removeInput.expectedCampaignRevision);
        if (revisionError !== null) return { ok: false, error: revisionError };
        const inputHash = hashInput({
          campaignId: removeInput.campaignId,
          userId: removeInput.userId,
          expectedCampaignRevision: removeInput.expectedCampaignRevision,
        });
        const receiptKey = {
          actorId: ctx.actorId,
          commandKind: REMOVE_MEMBER_KIND,
          idempotencyKey: removeInput.idempotencyKey,
        };
        // Leave/removal replays a minimal own-command acknowledgement without
        // requiring current membership: the caller may have departed already.
        const replayRemoval = (
          receipt: { inputHash: string; resultJson: unknown; expiresAt: Date } | null,
        ): CampaignResult<MemberView> => {
          if (receipt === null) return { ok: false, error: errors.internal() };
          if (receipt.inputHash !== inputHash) return { ok: false, error: errors.mismatch() };
          if (receipt.expiresAt.getTime() <= now().getTime()) {
            return { ok: false, error: errors.result_unavailable() };
          }
          const stored = receipt.resultJson as { value?: unknown };
          return { ok: true, value: deserializeMember(stored.value) };
        };

        // Receipt-first: an exact replay returns the stored acknowledgement
        // without re-applying the removal.
        const preExisting = await repo.loadReceiptWithExpiry(input.pool, receiptKey);
        if (preExisting !== null) {
          return replayRemoval(preExisting);
        }

        const outcome = await withTransaction(async (client) => {
          // Departure stays available while archived: no status gate here.
          const campaign = await repo.lockCampaign(client, removeInput.campaignId);
          const caller =
            campaign === null ? null : await repo.loadMembership(client, removeInput.campaignId, ctx.actorId);
          const target =
            campaign === null ? null : await repo.loadMembership(client, removeInput.campaignId, removeInput.userId);
          // Re-check before any mutation: a waiter behind the row lock must
          // replay instead of re-applying or hitting a revision conflict.
          const raced = await repo.loadReceiptWithExpiry(client, receiptKey);
          if (raced !== null) {
            return { committed: false as const, receipt: raced };
          }
          if (campaign === null || !isActiveMember(caller)) {
            return { committed: false as const, failure: errors.not_found() as CampaignError };
          }
          const denial = authorizeRemoval({ caller, target });
          if (denial === "not_member" && target === null) {
            return { committed: false as const, failure: errors.not_found() as CampaignError };
          }
          if (denial !== null) {
            return { committed: false as const, failure: mapPolicyDenial(denial, errors) };
          }
          if (campaign.revision !== removeInput.expectedCampaignRevision) {
            return {
              committed: false as const,
              failure: errors.conflict(
                "The campaign has a newer revision. Retry with the latest revision and a new idempotency key.",
                campaign.revision,
              ),
            };
          }
          const bumped = await repo.bumpCampaignRevisionForMembership(client, {
            campaignId: campaign.campaignId,
            expectedRevision: removeInput.expectedCampaignRevision,
            now: now(),
          });
          if (bumped === null) {
            return {
              committed: false as const,
              failure: errors.conflict(
                "The campaign has a newer revision. Retry with the latest revision and a new idempotency key.",
                campaign.revision,
              ),
            };
          }
          const updated = await repo.updateMembership(client, {
            campaignId: campaign.campaignId,
            userId: removeInput.userId,
            status: "removed",
          });
          if (updated === null) {
            return { committed: false as const, failure: errors.internal() as CampaignError };
          }
          const value = toMemberView(updated);
          // Task 7 departure cleanup: destroy every content grant naming the
          // departing member in this campaign, in the same transaction.
          // Rejoin mints a new membership generation and never reactivates
          // these rows (they are deleted, not flagged). This always runs,
          // even when tests override afterMemberRemoved below.
          await repo.deleteContentGrantsForMember(client, {
            campaignId: campaign.campaignId,
            userId: removeInput.userId,
          });
          // Task 4 member return: adopted sheets detach to their original
          // owner (current state, revision/generation bumps) and campaign
          // sheets stay, inside the same transaction. An explicit hook
          // overrides the default (tests); a throw rolls everything back.
          const afterMemberRemoved =
            hooks?.afterMemberRemoved ??
            ((client: PoolClient, removal: {
              campaignId: CampaignId;
              userId: UserId;
              actorId: UserId;
              requestId: string;
              membership: MemberView;
            }) =>
              input.charactersPlacement
                .returnForMember(client, {
                  campaignId: removal.campaignId,
                  userId: removal.userId,
                  actorId: removal.actorId,
                  requestId: removal.requestId,
                })
                .then(() => undefined));
          await afterMemberRemoved(client, {
            campaignId: campaign.campaignId,
            userId: removeInput.userId,
            actorId: ctx.actorId,
            requestId: ctx.requestId,
            membership: value,
          });
          await repo.appendAudit(client, {
            campaignId: campaign.campaignId,
            actorId: ctx.actorId,
            kind: "campaign_member_removed",
            summary: "Campaign member removed",
            requestId: ctx.requestId,
          });
          const stored = {
            campaignId: campaign.campaignId,
            value: serializeMember(value),
            idempotencyKey: removeInput.idempotencyKey,
          };
          const inserted = await repo.tryInsertReceipt(client, {
            actorId: ctx.actorId,
            commandKind: REMOVE_MEMBER_KIND,
            idempotencyKey: removeInput.idempotencyKey,
            inputHash,
            campaignId: campaign.campaignId,
            resultJson: stored,
            expiresAt: new Date(now().getTime() + RECEIPT_TTL_MS),
          });
          if (!inserted) {
            // Lost a concurrent race after mutating: roll back so the second
            // application never commits, then replay the winner below.
            throw new ReceiptRace();
          }
          return { committed: true as const, value };
        }).catch(async (error) => {
          if (error instanceof ReceiptRace) {
            const receipt = await repo.loadReceiptWithExpiry(input.pool, receiptKey);
            return { committed: false as const, receipt };
          }
          throw error;
        });

        if ("failure" in outcome) return { ok: false, error: outcome.failure };
        if (outcome.committed) return { ok: true, value: outcome.value };
        return replayRemoval(outcome.receipt ?? null);
      } catch (error) {
        return unexpected("removeMember", error, ctx);
      }
    },

    async createCampaignCharacter(ctx, characterInput) {
      return await runPlacementTransaction(ctx, characterInput.campaignId, (client, mutationCtx, generation) =>
        input.charactersPlacement.createInCampaign(client, mutationCtx, {
          ...characterInput,
          membershipGeneration: generation,
        }),
      );
    },

    async assignCampaignControllers(ctx, assignInput) {
      return await runPlacementTransaction(ctx, assignInput.campaignId, (client, mutationCtx, generation) =>
        input.charactersPlacement.assign(client, mutationCtx, {
          ...assignInput,
          membershipGeneration: generation,
        }),
      );
    },

    async claimCampaignCharacter(ctx, claimInput) {
      return await runPlacementTransaction(ctx, claimInput.campaignId, (client, mutationCtx, generation) =>
        input.charactersPlacement.claim(client, mutationCtx, {
          ...claimInput,
          membershipGeneration: generation,
        }),
      );
    },

    async adoptCampaignCharacter(ctx, adoptInput) {
      return await runPlacementTransaction(ctx, adoptInput.campaignId, (client, mutationCtx, generation) =>
        input.charactersPlacement.adopt(client, mutationCtx, {
          ...adoptInput,
          membershipGeneration: generation,
        }),
      );
    },
  };

  function mapPolicyDenial(
    denial: "not_member" | "not_manager" | "owner_immutable" | "owner_only" | "self_only",
    errs: typeof errors,
  ): CampaignError {
    switch (denial) {
      case "not_member":
        return errs.not_found();
      case "not_manager":
      case "owner_only":
        // Management-role failures collapse to not_found, consistent with
        // update: a non-manager must not learn whether the target membership
        // exists. Only definite caller errors stay bad_request below.
        return errs.not_found();
      case "owner_immutable":
        return errs.bad_request("The campaign owner role cannot be changed or removed. Archive the campaign instead.");
      case "self_only":
        return errs.bad_request("Players may only leave the campaign themselves.");
    }
  }
}
