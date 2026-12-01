import { ROLL_VISIBILITY_PREDICATE } from "../campaigns/persistence.js";
import { canReadRoll, type MembershipRecord } from "../campaigns/policy.js";
import { sameComposition, type CampaignRollContext, type Composition, type DeckContext, type DeckState } from "../systems/runtime.js";
import {preparePushCommit,insertPushRoll,narrowerAudience} from "./push.js";
import type {PushContext, ExtensionRef} from "../systems/runtime.js";
import type { Pool, PoolClient } from "pg";
import { releaseItemImages, removeReleasedItemImages } from "../platform/item-image-storage.js";

import type {
  DefinitionId,
  NormalizedRoll,
  NormalizedRollAudience,
  RuntimeStateV1,
  VersionId,
} from "../systems/runtime.js";

/**
 * I6 Task 8: one shared wire/storage vocabulary for roll audiences
 * (`owner_only` | `gm_only` | `campaign`). Standalone rolls are always
 * `owner_only`; attached rolls carry the effective audience fixed at first
 * claim. The Runtime never decides this; Characters composes it after
 * resolution.
 */
export type RollAudience = NormalizedRollAudience;

export type CharacterId = string;
export type UserId = string;
export type ExecutionId = string;

export type CharacterLifecycle = "active" | "archived";

export type CharacterRecord = {
  characterId: CharacterId;
  /** Standalone owner; NULL while the character is attached to a campaign. */
  ownerId: UserId | null;
  /** Campaign custody; NULL for standalone characters (ownership union). */
  campaignId: string | null;
  placementGeneration: number;
  /** Immutable adopter recorded at adoption; NULL for standalone and campaign-created sheets. */
  returnOwnerId: UserId | null;
  systemVersionId: VersionId;
  /** Design 6.8: extension versions the character is built on, sorted by extensionId. */
  extensions: ExtensionRef[];
  entityDefinitionId: DefinitionId;
  name: string;
  revision: number;
  state: RuntimeStateV1;
  visibility: "owner_only";
  lifecycle: CharacterLifecycle;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type CharacterExecutionRecord = {
  executionId: ExecutionId;
  actorId: UserId;
  commandKind: string;
  idempotencyKey: string;
  inputHash: string;
  characterId: CharacterId | null;
  status: "pending" | "completed";
  resultJson: unknown;
  createdAt: Date;
  expiresAt: Date;
};

export type CreateCharacterInput = {
  character: {
    characterId: CharacterId;
    ownerId: UserId;
    systemVersionId: VersionId;
    /** Design 6.8: authorized, composition-checked extension versions. */
    extensions?: readonly ExtensionRef[];
    entityDefinitionId: DefinitionId;
    name: string;
    state: RuntimeStateV1;
    createdAt: Date;
  };
  execution: {
    executionId: ExecutionId;
    actorId: UserId;
    commandKind: string;
    idempotencyKey: string;
    inputHash: string;
    resultJson: unknown;
    expiresAt: Date;
  };
  activity: {
    kind: string;
    payloadJson: unknown;
    requestId: string;
  };
  audit: {
    actorId: UserId;
    kind: string;
    summary: string;
    requestId: string;
  };
};

export type CharacterPageCursor = {
  updatedAt: string;
  characterId: CharacterId;
};

/**
 * I6 Task 5: original placement/policy scope carried inside every stored
 * command result. Standalone commits store NULL; attached commits store the
 * campaign, the character placement generation and the actor's membership
 * generation at commit time. Replays reauthorize against CURRENT scope and
 * never trust the stored bytes alone.
 *
 * I6 Task 8: attached roll commits additionally fix the effective audience
 * (explicit per-roll audience, else the campaign default read under the
 * campaign lock) in `audience`. Same-key replays reuse this recorded value
 * even when the campaign default later changes; a changed explicit audience
 * hashes differently and mismatches instead of widening the stored roll.
 * NULL for non-roll commands and standalone commits (standalone is always
 * `owner_only`).
 */
export type StoredResultScope = {
  campaignId: string;
  placementGeneration: number;
  membershipGeneration: number;
  audience: RollAudience | null;
} | null;

export type TxBuildArgs = {
  record: CharacterRecord;
  /** Active controllers at commit; empty for standalone records. */
  controllers: UserId[];
  scope: StoredResultScope;
  /**
   * I6 Task 8: effective roll audience for this commit (NULL when the
   * command produced no roll). The receipt's roll is composed with this
   * value; the Runtime's own `owner_only` stamp is never authoritative for
   * attached rolls.
   */
  rollAudience?: RollAudience | null;
  rollId?: string | null;
};

export type CampaignRollOptions = {
  targets: { characterId: string; name: string }[];
  rolls: { rollId: string; output: string }[];
};
export type CampaignRollSelection = { targetCharacterId?: string; respondsTo?: string };
type CommandTransaction = {
  executionId: ExecutionId;
  characterId: CharacterId;
  actorId: UserId;
  expectedRevision: number;
};

export type DeferredCampaignRoll = CommandTransaction & {
  campaign: { campaignId: string };
  selection: CampaignRollSelection & { targetEntityIds?: string[] };
  source: CharacterRecord;
  membershipGeneration: number;
  resolve: (context: CampaignRollContext) =>
    | { ok: true; value: ApplyCommandInput }
    | { ok: false; error: import("./index.js").CharacterError; retryable: boolean };
};

/**
 * Design 6.4 (C13): a draw or shuffle resolves inside the transaction, after
 * the deck state is read under the campaign or character lock, so concurrent
 * draws never deal the same card.
 */
export type DeferredDeckAction = CommandTransaction & {
  campaign?: { campaignId: string };
  deck: { deckId: string };
  source: CharacterRecord;
  membershipGeneration?: number;
  resolve: (context: DeckContext) =>
    | { ok: true; value: ApplyCommandInput }
    | { ok: false; error: import("./index.js").CharacterError; retryable: boolean };
};

export type ApplyCommandInput = CommandTransaction & {
  /** New remaining order of a deck, stored with the command. */
  deckState?: DeckState;
  /** Revision of the source state validated by Systems, checked under the character lock. */
  pushResolutionRevision?: number;
  pushContext?: PushContext;
  precondition?: (client: PoolClient) => Promise<import("./index.js").CharacterError | null>;
  nextState: RuntimeStateV1;
  stateChanged: boolean;
  roll: NormalizedRoll | null;
  activity: {
    kind: string;
    payloadJson: unknown;
    requestId: string;
  };
  resultExpiresAt: Date;
  buildResult: (args: TxBuildArgs) => unknown;
  /**
   * I6 Task 5: attached-sheet path. Locks the campaign row BEFORE the
   * character row (campaign → character order), rechecks membership and
   * controller capability in-transaction, stores the placement scope on
   * activity and receipt, and never bumps the campaign revision for
   * ordinary sheet edits.
   *
   * I6 Task 8: also resolves the effective roll audience in-transaction
   * (explicit request, else the locked campaign default) and commits the
   * roll, the campaign activity reference and the receipt atomically. The
   * Runtime calculation already ran outside the campaign lock.
   */
  campaign?: { campaignId: string };
  /**
   * I6 Task 8: requested roll audience (`null` when the command omitted it
   * and the locked campaign default applies). Validated before claim;
   * unknown values never reach the transaction. Standalone commits accept
   * only `owner_only`/omitted and retain existing behavior.
   */
  rollAudience?: { requested: RollAudience | null };
};

export type ApplyCommandOutcome =
  | {kind:"precondition_failed";error:import("./index.js").CharacterError;retryable?:boolean}
  | { kind: "applied"; record: CharacterRecord; resultJson: unknown }
  | { kind: "already_completed"; resultJson: unknown }
  | { kind: "not_found" }
  | { kind: "archived" }
  | { kind: "conflict"; latestRevision: number };

export type ManagementMutation =
  | { kind: "rename"; name: string }
  | { kind: "transferOwnership"; toUserId: UserId }
  | { kind: "archive" }
  | { kind: "recover" }
  /**
   * Design 6.7/6.8: move to another composition of the same system (base
   * version plus extensions). Standalone only; the module verified
   * `nextState` against the target at `expectedRevision`. `previous` is
   * stored as the revert target (null after a revert).
   */
  | {
      kind: "changeVersion";
      from: Composition;
      to: Composition;
      previous: Composition | null;
      nextState: RuntimeStateV1;
      /** Entries whose template art changed; their image pins move with the state. */
      repinEntryIds: string[];
    };

export type ApplyManagementCommandInput = {
  executionId: ExecutionId;
  characterId: CharacterId;
  actorId: UserId;
  expectedRevision: number;
  mutation: ManagementMutation;
  activity: {
    kind: string;
    payloadJson: unknown;
    requestId: string;
  };
  audit: {
    kind: string;
    summary: string;
    requestId: string;
  };
  resultExpiresAt: Date;
  buildResult: (args: TxBuildArgs) => unknown;
  /**
   * I6 Task 5: attached-sheet path (rename/archive/recover; transfer is
   * always denied before reaching the transaction). Lifecycle mutations
   * additionally require a game-master role when requireManager is set.
   */
  campaign?: { campaignId: string; requireManager: boolean };
};

export type ApplyManagementCommandOutcome =
  | { kind: "applied"; record: CharacterRecord; resultJson: unknown }
  | { kind: "already_completed"; resultJson: unknown }
  | { kind: "not_found" }
  | { kind: "invalid_target" }
  | { kind: "conflict"; latestRevision: number };

export type DuplicateCharacterInput = {
  executionId: ExecutionId;
  /**
   * I6 Task 5: the duplication source, locked and rechecked in-transaction
   * so an adoption racing the snapshot cannot leak attached state into a
   * personal copy.
   */
  source: { characterId: CharacterId; actorId: UserId; expectedRevision: number };
  duplicate: {
    characterId: CharacterId;
    ownerId: UserId;
    systemVersionId: VersionId;
    entityDefinitionId: DefinitionId;
    name: string;
    state: RuntimeStateV1;
    createdAt: Date;
  };
  activity: {
    kind: string;
    payloadJson: unknown;
    requestId: string;
  };
  audit: {
    kind: string;
    summary: string;
    requestId: string;
  };
  resultExpiresAt: Date;
  buildResult: (args: TxBuildArgs) => unknown;
};

export type DuplicateCharacterOutcome =
  | { kind: "conflict"; latestRevision: number }
  | { kind: "applied"; record: CharacterRecord; resultJson: unknown }
  | { kind: "already_completed"; resultJson: unknown }
  | { kind: "not_found" }
  | { kind: "archived" };

export type CampaignMembershipSnapshot = {
  campaignId: string;
  userId: UserId;
  role: "owner" | "co_gm" | "player";
  status: "active" | "removed";
  generation: number;
};

/**
 * I6 Task 5: one consistent read-only snapshot for campaign authorization:
 * the character row in any scope, its campaign status, the actor's
 * membership and the current controllers. NULL when the character is
 * missing. Callers combine this with the pure `campaigns/policy.ts`
 * predicates; no owner-only helper authorizes attached data.
 */
export type AttachedAuthorization = {
  record: CharacterRecord;
  campaign: { id: string; status: string; rollAudienceDefault: RollAudience } | null;
  membership: CampaignMembershipSnapshot | null;
  controllers: UserId[];
};

/** Scope filter for history reads: undefined = unfiltered (legacy), NULL = standalone, id = one campaign. */
export type ActivityScopeFilter = { scopeCampaignId?: string | null };

export type CharacterActivityRow = {
  roll?: NormalizedRoll;
  id: string;
  characterRevision: number;
  kind: string;
  payloadJson: unknown;
  rollId: string | null;
  requestId: string;
  occurredAt: Date;
  cursorText: string;
  /**
   * I6 Task 8 fix: roll authorship/audience for per-reader existence
   * redaction in the character-activity path (NULL when the event carries
   * no roll). The read layer nulls `rollId` for readers outside the roll
   * audience while keeping revision/state-change visibility.
   */
  rollActorId: string | null;
  rollAudience: RollAudience | null;
};

/**
 * Keyset-pagination anchor for activity. `occurredAtText` carries the precise
 * `occurred_at` value from Postgres (microsecond precision) as text instead of
 * a `Date`, because a JS `Date` only holds milliseconds and would break the
 * `(occurred_at, id) < cursor` comparison for rows sharing the same millisecond.
 */
export type CharacterActivityCursor = { occurredAtText: string; id: string };

export interface CharacterPersistenceRepository {
  loadExecution(input: {
    actorId: UserId;
    commandKind: string;
    idempotencyKey: string;
  }): Promise<CharacterExecutionRecord | null>;

  createCharacterTx(input: CreateCharacterInput): Promise<CharacterRecord>;

  openOwnedCharacter(characterId: CharacterId, ownerId: UserId): Promise<CharacterRecord | null>;

  /**
   * Ownership-union scope for one character in any placement: NULL when the
   * row does not exist. Attached rows (campaignId non-null) must never
   * authorize owner-only paths; standalone receipts must never replay them.
   */
  /** Design 6.7 revert target; null when there is none or the row is missing. */
  /** Design 6.7/6.8: the composition recorded before the most recent change. */
  loadPreviousComposition(characterId: CharacterId): Promise<Composition | null>;

  loadCharacterScope(characterId: CharacterId): Promise<{
    characterId: CharacterId;
    ownerId: UserId | null;
    campaignId: string | null;
    placementGeneration: number;
    returnOwnerId: UserId | null;
    revision: number;
    lifecycle: CharacterLifecycle;
    systemVersionId: VersionId;
  } | null>;

  listOwnedCharactersPage(
    ownerId: UserId,
    page: { limit: number; cursor: CharacterPageCursor | null },
  ): Promise<Array<CharacterRecord & { updatedAtCursor: string }>>;

  loadCampaignRollOptions(input: {
    source: CharacterRecord; member: MembershipRecord; targetEntityIds?: string[]; includeRolls: boolean;
  }): Promise<CampaignRollOptions | null>;
  applyCommandTx(input: ApplyCommandInput | DeferredCampaignRoll | DeferredDeckAction): Promise<ApplyCommandOutcome>;
  /** Remaining cards per deck for a campaign or, when `campaignId` is null, a standalone character. */
  loadDeckCounts(owner: { campaignId: string | null; characterId: string }): Promise<Map<string, string[]>>;

  applyManagementCommandTx(input: ApplyManagementCommandInput): Promise<ApplyManagementCommandOutcome>;

  duplicateCharacterTx(input: DuplicateCharacterInput): Promise<DuplicateCharacterOutcome>;

  finalizeExecutionError(input: { executionId: ExecutionId; resultJson: unknown; expiresAt: Date }): Promise<void>;

  changedDefinitionIdsSinceRevision(
    characterId: CharacterId,
    sinceRevision: number,
    scope?: ActivityScopeFilter,
  ): Promise<{ changedDefinitionIds: DefinitionId[]; latestActivity: { id: string; occurredAtText: string } | null }>;

  listActivityPage(
    characterId: CharacterId,
    page: { limit: number; cursor: CharacterActivityCursor | null },
    scope?: ActivityScopeFilter,
  ): Promise<CharacterActivityRow[]>;

  /**
   * I6 Task 5 campaign authorization snapshot (single read-only
   * transaction). Reads only; callers recheck inside write transactions.
   */
  loadCampaignAuthorization(
    characterId: CharacterId,
    actorId: UserId,
  ): Promise<AttachedAuthorization | null>;

  recordAudit(input: { characterId: CharacterId; actorId: UserId; kind: string; summary: string; requestId: string }): Promise<void>;
}

type CharacterRow = {
  id: string;
  owner_id: string | null;
  campaign_id: string | null;
  placement_generation: number;
  return_owner_id: string | null;
  system_version_id: string;
  entity_definition_id: string;
  name: string;
  revision: number;
  state_json: unknown;
  visibility: string;
  lifecycle: string;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
  extensions_json: ExtensionRef[];
};

/**
 * Design 6.8: a character's extensions live in `character_extensions` (FK
 * protected); every character read returns them as one sorted JSON column.
 */
export const CHARACTER_EXTENSIONS_COLUMN = `COALESCE((SELECT jsonb_agg(jsonb_build_object('extensionId', ce.extension_id, 'versionId', ce.extension_version_id) ORDER BY ce.extension_id)
  FROM character_extensions ce WHERE ce.character_id = characters.id), '[]'::jsonb) AS extensions_json`;

/** Replaces a character's extension rows (inside the caller's transaction). */
export async function writeCharacterExtensions(
  client: PoolClient,
  characterId: CharacterId,
  extensions: readonly ExtensionRef[],
): Promise<void> {
  await client.query("DELETE FROM character_extensions WHERE character_id = $1", [characterId]);
  for (const ref of extensions) {
    await client.query(
      "INSERT INTO character_extensions (character_id, extension_id, extension_version_id) VALUES ($1, $2, $3)",
      [characterId, ref.extensionId, ref.versionId],
    );
  }
}

export function sortExtensionRefs(extensions: readonly ExtensionRef[]): ExtensionRef[] {
  return [...extensions]
    .map((ref) => ({ extensionId: ref.extensionId, versionId: ref.versionId }))
    .sort((a, b) => (a.extensionId < b.extensionId ? -1 : a.extensionId > b.extensionId ? 1 : 0));
}

type ExecutionRow = {
  execution_id: string;
  actor_id: string;
  command_kind: string;
  idempotency_key: string;
  input_hash: string;
  character_id: string | null;
  status: string;
  result_json: unknown;
  created_at: Date;
  expires_at: Date;
};

export async function loadCampaignRollContext(
  client: Pick<PoolClient, "query">,
  record: CharacterRecord,
  member: MembershipRecord,
  selection: DeferredCampaignRoll["selection"],
): Promise<
  | { ok: true; context: CampaignRollContext; audience: RollAudience | null }
  | { ok: false; error: import("./index.js").CharacterError }
> {
  const context: CampaignRollContext = {};
  let audience: RollAudience | null = null;
  if (selection.targetCharacterId) {
    const { rows: [row] } = await client.query<CharacterRow>(
      `SELECT id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id,
              entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at,
              created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}
         FROM characters WHERE id = $1 AND campaign_id = $2 AND entity_definition_id = ANY($3::text[]) AND lifecycle = 'active' FOR UPDATE`,
      [selection.targetCharacterId, member.campaignId, selection.targetEntityIds ?? []],
    );
    if (!row || !sameComposition(record, toCharacterRecord(row))) {
      return { ok: false, error: { code: "not_found", message: "Target character not found." } };
    }
    context.target = { characterId: row.id, entityId: row.entity_definition_id, state: toCharacterRecord(row).state };
  }
  if (selection.respondsTo) {
    const { rows: [roll] } = await client.query<{ total: number; audience: RollAudience; principal_id: string }>(
      `SELECT total, audience, COALESCE(audience_actor_id, actor_id) AS principal_id
         FROM character_rolls WHERE id = $1 AND scope_campaign_id = $2`,
      [selection.respondsTo, member.campaignId],
    );
    if (!roll || !canReadRoll({
      roll: { campaignId: member.campaignId, actorId: roll.principal_id, audience: roll.audience }, membership: member,
    })) {
      return { ok: false, error: { code: "not_found", message: "Recorded roll not found." } };
    }
    const prior = await client.query(
      `SELECT 1 FROM character_rolls
        WHERE responds_to_roll_id = $1 AND actor_id = $2 AND COALESCE(push_attempt, 0) = 0`,
      [selection.respondsTo, member.userId],
    );
    if (prior.rowCount) return { ok: false, error: { code: "conflict", message: "You already responded to this roll." } };
    context.opposed = { rollId: selection.respondsTo, total: roll.total };
    audience = roll.audience;
  }
  return { ok: true, context, audience };
}

type DeckOwner = { campaignId: string } | { characterId: string };

async function loadDeckContext(client: PoolClient, owner: DeckOwner, deckId: string): Promise<DeckContext> {
  const { rows: [row] } = await client.query<{ shuffle_id: string; remaining_json: string[] }>(
    `SELECT shuffle_id, remaining_json FROM deck_states
      WHERE deck_id = $1 AND ${"campaignId" in owner ? "campaign_id" : "character_id"} = $2 FOR UPDATE`,
    [deckId, "campaignId" in owner ? owner.campaignId : owner.characterId],
  );
  return { state: row ? { shuffleId: row.shuffle_id, remaining: row.remaining_json } : null };
}

async function storeDeckState(client: PoolClient, owner: DeckOwner, deck: DeckState | undefined): Promise<void> {
  if (deck === undefined) return;
  const campaign = "campaignId" in owner;
  await client.query(
    `INSERT INTO deck_states (${campaign ? "campaign_id" : "character_id"}, deck_id, shuffle_id, remaining_json)
     VALUES ($1, $2, $3, $4::jsonb)
     ON CONFLICT (${campaign ? "campaign_id" : "character_id"}, deck_id) WHERE ${campaign ? "campaign_id" : "character_id"} IS NOT NULL
     DO UPDATE SET shuffle_id = EXCLUDED.shuffle_id, remaining_json = EXCLUDED.remaining_json, updated_at = now()`,
    [campaign ? owner.campaignId : owner.characterId, deck.deckId, deck.shuffleId, JSON.stringify(deck.remaining)],
  );
}

/** A deferred deck action resolves only against the snapshot the rules were prepared for. */
async function resolveDeckTransaction(
  client: PoolClient,
  transaction: DeferredDeckAction,
  record: CharacterRecord,
  owner: DeckOwner,
): Promise<{ ok: true; value: ApplyCommandInput } | { ok: false; outcome: ApplyCommandOutcome }> {
  if (transaction.source.revision !== record.revision) {
    return { ok: false, outcome: { kind: "conflict", latestRevision: record.revision } };
  }
  if (transaction.source.placementGeneration !== record.placementGeneration || !sameComposition(transaction.source, record)) {
    return { ok: false, outcome: { kind: "not_found" } };
  }
  const resolved = transaction.resolve(await loadDeckContext(client, owner, transaction.deck.deckId));
  return resolved.ok
    ? resolved
    : { ok: false, outcome: { kind: "precondition_failed", error: resolved.error, retryable: resolved.retryable } };
}

/**
 * I6 Task 5 attached-sheet command path. The caller holds an open
 * transaction with the execution row already locked; this locks the campaign
 * row BEFORE the character row, rechecks membership/capability/revision, and
 * commits state, roll, campaign-scoped activity and the scope-carrying receipt
 * together. Ordinary sheet edits never bump the campaign revision. A scope
 * change racing the pre-transaction snapshot (return/detach, or a move to a
 * different campaign) denies rather than executing against the wrong scope.
 */
async function applyCommandCampaignTx(
  client: PoolClient,
  transaction: ApplyCommandInput | DeferredCampaignRoll | DeferredDeckAction,
  campaignId: string,
): Promise<ApplyCommandOutcome> {
  const campaign = await lockCampaignForWrite(client, campaignId);
  const membership = campaign === null ? null : await loadTxMembership(client, campaignId, transaction.actorId);
  if (campaign === null || membership === null || membership.status !== "active") {
    await client.query("ROLLBACK");
    return { kind: "not_found" };
  }
  const charResult = await client.query<CharacterRow>(
    `SELECT id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}
       FROM characters WHERE id = $1 FOR UPDATE`,
    [transaction.characterId],
  );
  const charRow = charResult.rows[0];
  if (charRow === undefined || charRow.campaign_id !== campaignId) {
    await client.query("ROLLBACK");
    return { kind: "not_found" };
  }
  const controllers = await loadTxControllers(client, transaction.characterId);
  if (!isTxManager(membership.role) && !controllers.includes(transaction.actorId)) {
    await client.query("ROLLBACK");
    return { kind: "not_found" };
  }
  if (campaign.status !== "active") {
    await client.query("ROLLBACK");
    return { kind: "conflict", latestRevision: charRow.revision };
  }
  if (charRow.lifecycle === "archived") {
    await client.query("ROLLBACK");
    return { kind: "archived" };
  }
  if (charRow.revision !== transaction.expectedRevision) {
    const latestRevision = charRow.revision;
    await client.query("ROLLBACK");
    return { kind: "conflict", latestRevision };
  }

  const txMember: MembershipRecord = {
    campaignId, userId: transaction.actorId, role: membership.role as MembershipRecord["role"],
    status: "active", generation: membership.generation, createdAt: new Date(0), updatedAt: new Date(0),
  };
  let input: ApplyCommandInput;
  let opposedAudience: RollAudience | null = null;
  if ("selection" in transaction) {
    const record = toCharacterRecord(charRow);
    if (transaction.source.revision !== record.revision) {
      await client.query("ROLLBACK");
      return { kind: "conflict", latestRevision: record.revision };
    }
    if (transaction.membershipGeneration !== membership.generation
      || transaction.source.placementGeneration !== record.placementGeneration
      || !sameComposition(transaction.source, record)) {
      await client.query("ROLLBACK");
      return { kind: "not_found" };
    }
    const selected = await loadCampaignRollContext(client, record, txMember, transaction.selection);
    if (!selected.ok) {
      await client.query("ROLLBACK");
      return { kind: "precondition_failed", error: selected.error };
    }
    opposedAudience = selected.audience;
    const resolved = transaction.resolve(selected.context);
    if (!resolved.ok) {
      await client.query("ROLLBACK");
      return { kind: "precondition_failed", error: resolved.error, retryable: resolved.retryable };
    }
    input = resolved.value;
  } else if ("deck" in transaction) {
    if (transaction.membershipGeneration !== membership.generation) {
      await client.query("ROLLBACK");
      return { kind: "not_found" };
    }
    const resolved = await resolveDeckTransaction(client, transaction, toCharacterRecord(charRow), { campaignId });
    if (!resolved.ok) {
      await client.query("ROLLBACK");
      return resolved.outcome;
    }
    input = resolved.value;
  } else {
    input = transaction;
  }

  if (input.precondition !== undefined) {
    const error = await input.precondition(client);
    if (error !== null) { await client.query("ROLLBACK"); return {kind:"precondition_failed",error}; }
  }
  const requested = input.rollAudience?.requested ?? campaign.rollAudienceDefault;
  const audience = opposedAudience === null ? requested : narrowerAudience(requested, opposedAudience);
  const pushCommit = await preparePushCommit(client, input, toCharacterRecord(charRow), audience, txMember);
  if(!pushCommit.ok){await client.query("ROLLBACK");return {kind:"precondition_failed",error:pushCommit.error};}
  let updatedRow = charRow;
  if (input.stateChanged) {
    const updated = await client.query<CharacterRow>(
      `UPDATE characters
          SET state_json = $1::jsonb, revision = revision + 1, updated_at = now()
        WHERE id = $2
        RETURNING id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}`,
      [JSON.stringify(input.nextState), input.characterId],
    );
    updatedRow = requireRow(updated.rows[0], "applyCommandCampaignTx.update");
  }
  const releasedArt = await syncEntryImages(client, input);

  // I6 Task 8: the effective audience is fixed here, under the campaign
  // lock, at first claim: an explicit permitted audience wins, otherwise the
  // current campaign default applies. Same-key replays never reach this
  // path (early replay / already_completed), so later default changes
  // cannot move the recorded audience or dice.
  const effectiveAudience: RollAudience = pushCommit.value?.audience ?? audience;

  let rollId: string | null = null;
  if(input.roll?.push&&pushCommit.value){rollId=await insertPushRoll(client,input,pushCommit.value);}
  else if (input.roll !== null) {
    const insertedRoll = await client.query<{ id: string }>(
      `INSERT INTO character_rolls
         (character_id, actor_id, action_id, execution_id, expression, dice_json, bindings_json, total, rendered_output, audience, request_id, scope_campaign_id, breakdown_json, target_character_id, responds_to_roll_id)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11, $12, $13::jsonb, $14, $15)
       RETURNING id`,
      [
        updatedRow.id,
        input.actorId,
        input.roll.actionId,
        input.executionId,
        input.roll.expression,
        JSON.stringify(input.roll.dice),
        JSON.stringify(input.roll.bindings),
        input.roll.total,
        input.roll.output,
        effectiveAudience,
        input.activity.requestId,
        campaignId,
        JSON.stringify(input.roll.breakdown),
        input.roll.targetCharacterId ?? null,
        input.roll.respondsTo ?? null,
      ],
    );
    rollId = requireRow(insertedRoll.rows[0], "applyCommandCampaignTx.roll").id;
  }
  await storeDeckState(client, { campaignId }, input.deckState);

  await client.query(
    `INSERT INTO character_activity_events (character_id, character_revision, kind, payload_json, roll_id, request_id, scope_campaign_id)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)`,
    [
      updatedRow.id,
      updatedRow.revision,
      input.activity.kind,
      JSON.stringify(input.activity.payloadJson),
      rollId,
      input.activity.requestId,
      campaignId,
    ],
  );

  // I6 Task 8: the campaign activity reference commits in the same
  // transaction: one minimal `roll_executed` event per campaign roll carrying
  // the roll source only (never bindings, inputs or sheet state). A denied
  // permission or failed roll insert rolls everything back: no partial event.
  if (rollId !== null) {
    await client.query(
      `INSERT INTO campaign_activity_events (campaign_id, actor_id, kind, source_content_id, source_roll_id, request_id)
       VALUES ($1, $2, 'roll_executed', NULL, $3, $4)`,
      [campaignId, input.actorId, rollId, input.activity.requestId],
    );
  }

  const record = toCharacterRecord(updatedRow);
  const scope: StoredResultScope = {
    campaignId,
    placementGeneration: updatedRow.placement_generation,
    membershipGeneration: membership.generation,
    audience: rollId === null ? null : effectiveAudience,
  };
  const resultJson = input.buildResult({ record, controllers, scope, rollId, rollAudience: rollId === null ? null : effectiveAudience });
  await client.query(
    `UPDATE character_command_executions
        SET status = 'completed', result_json = $1::jsonb, expires_at = $2
      WHERE execution_id = $3`,
    [JSON.stringify(resultJson), input.resultExpiresAt, input.executionId],
  );
  await client.query("COMMIT");
  await removeReleasedItemImages(releasedArt);
  return { kind: "applied", record, resultJson };
}

/**
 * I6 Task 5 attached-sheet management path (rename, archive, recover).
 * Transfer never reaches a transaction while attached. Lifecycle mutations
 * require a game-master role when requireManager is set; renames admit
 * controllers as well. Same lock order and scope-deny discipline as the
 * command path above.
 */
async function applyManagementCampaignTx(
  client: PoolClient,
  input: ApplyManagementCommandInput,
  campaignId: string,
  requireManager: boolean,
): Promise<ApplyManagementCommandOutcome> {
  if (input.mutation.kind === "transferOwnership") {
    await client.query("ROLLBACK");
    return { kind: "not_found" };
  }
  const campaign = await lockCampaignForWrite(client, campaignId);
  const membership = campaign === null ? null : await loadTxMembership(client, campaignId, input.actorId);
  if (campaign === null || membership === null || membership.status !== "active") {
    await client.query("ROLLBACK");
    return { kind: "not_found" };
  }
  const charResult = await client.query<CharacterRow>(
    `SELECT id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}
       FROM characters WHERE id = $1 FOR UPDATE`,
    [input.characterId],
  );
  const charRow = charResult.rows[0];
  if (charRow === undefined || charRow.campaign_id !== campaignId) {
    await client.query("ROLLBACK");
    return { kind: "not_found" };
  }
  const controllers = await loadTxControllers(client, input.characterId);
  const manager = isTxManager(membership.role);
  if (requireManager ? !manager : !manager && !controllers.includes(input.actorId)) {
    await client.query("ROLLBACK");
    return { kind: "not_found" };
  }
  if (campaign.status !== "active") {
    await client.query("ROLLBACK");
    return { kind: "conflict", latestRevision: charRow.revision };
  }
  if (charRow.revision !== input.expectedRevision) {
    const latestRevision = charRow.revision;
    await client.query("ROLLBACK");
    return { kind: "conflict", latestRevision };
  }

  let updated: { rows: CharacterRow[] };
  switch (input.mutation.kind) {
    case "rename":
      updated = await client.query<CharacterRow>(
        `UPDATE characters SET name = $1, revision = revision + 1, updated_at = now()
          WHERE id = $2
        RETURNING id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}`,
        [input.mutation.name, input.characterId],
      );
      break;
    case "archive":
      updated = await client.query<CharacterRow>(
        `UPDATE characters SET lifecycle = 'archived', archived_at = now(), revision = revision + 1, updated_at = now()
          WHERE id = $1
        RETURNING id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}`,
        [input.characterId],
      );
      break;
    case "recover":
      updated = await client.query<CharacterRow>(
        `UPDATE characters SET lifecycle = 'active', archived_at = null, revision = revision + 1, updated_at = now()
          WHERE id = $1
        RETURNING id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}`,
        [input.characterId],
      );
      break;
    default:
      // Transfer and version changes are standalone-only; the module denies them first.
      throw new Error(`applyManagementCampaignTx: unsupported mutation ${input.mutation.kind}`);
  }
  const updatedRow = requireRow(updated.rows[0], "applyManagementCampaignTx.update");

  await client.query(
    `INSERT INTO character_activity_events (character_id, character_revision, kind, payload_json, request_id, scope_campaign_id)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6)`,
    [updatedRow.id, updatedRow.revision, input.activity.kind, JSON.stringify(input.activity.payloadJson), input.activity.requestId, campaignId],
  );
  await client.query(
    `INSERT INTO character_audit_records (character_id, actor_id, kind, summary, request_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [updatedRow.id, input.actorId, input.audit.kind, input.audit.summary, input.audit.requestId],
  );

  const record = toCharacterRecord(updatedRow);
  const scope: StoredResultScope = {
    campaignId,
    placementGeneration: updatedRow.placement_generation,
    membershipGeneration: membership.generation,
    // I6 Task 8: management commands produce no roll.
    audience: null,
  };
  const resultJson = input.buildResult({ record, controllers, scope });
  await client.query(
    `UPDATE character_command_executions
        SET status = 'completed', result_json = $1::jsonb, expires_at = $2
      WHERE execution_id = $3`,
    [JSON.stringify(resultJson), input.resultExpiresAt, input.executionId],
  );
  await client.query("COMMIT");
  return { kind: "applied", record, resultJson };
}

/**
 * Design 6.7: a version change can move an entry to the target template's art.
 * The entry-image read path only serves art matching `pinned_asset_id`, so the
 * pin moves in the same transaction. Player overrides are kept as they are.
 */
export async function repinEntryImages(
  client: PoolClient,
  characterId: CharacterId,
  entries: Record<string, { image?: { fileId: string } }>,
  entryIds: readonly string[],
): Promise<void> {
  for (const entryId of entryIds) {
    const fileId = entries[entryId]?.image?.fileId ?? null;
    await client.query(`INSERT INTO character_entry_images(character_id,entry_id,pinned_asset_id,overridden,revision)
      SELECT $1,$2,$3,false,0 WHERE $3::uuid IS NOT NULL OR EXISTS(SELECT 1 FROM character_entry_images WHERE character_id=$1 AND entry_id=$2)
      ON CONFLICT(character_id,entry_id) DO UPDATE SET pinned_asset_id=EXCLUDED.pinned_asset_id,revision=character_entry_images.revision+1`,
      [characterId, entryId, fileId]);
  }
}

/**
 * Keeps the entry art links in step with entry placement and removal. Returns
 * the storage keys of item art this released (design 7.8): the caller removes
 * those files after COMMIT.
 */
async function syncEntryImages(client: PoolClient, input: ApplyCommandInput): Promise<string[]> {
  if (input.activity.kind !== "entry_added" && input.activity.kind !== "entry_removed") return [];
  const payload = input.activity.payloadJson as { entryId?: unknown } | null;
  if (typeof payload?.entryId !== "string") throw new Error("Entry activity needs its validated entry ID");
  const entryId = payload.entryId;
  const previous = (await client.query<{ pinned_asset_id: string | null; asset_id: string | null }>(
    "SELECT pinned_asset_id,asset_id FROM character_entry_images WHERE character_id=$1 AND entry_id=$2",
    [input.characterId, entryId],
  )).rows[0];
  if (input.activity.kind === "entry_removed") {
    await client.query("UPDATE character_entry_images SET pinned_asset_id=NULL,asset_id=NULL,description='',overridden=false,revision=revision+1 WHERE character_id=$1 AND entry_id=$2", [input.characterId, entryId]);
  } else {
    const image = input.nextState.entries?.[entryId]?.image;
    // Persist a character-scoped retention FK with placement. Retired IDs keep
    // a counter tombstone so reusing a UUID cannot revive an earlier override.
    await client.query(`INSERT INTO character_entry_images(character_id,entry_id,pinned_asset_id,overridden,revision)
      SELECT $1,$2,$3,false,0 WHERE $3::uuid IS NOT NULL OR EXISTS(SELECT 1 FROM character_entry_images WHERE character_id=$1 AND entry_id=$2)
      ON CONFLICT(character_id,entry_id) DO UPDATE SET pinned_asset_id=EXCLUDED.pinned_asset_id,asset_id=NULL,description='',overridden=false,revision=character_entry_images.revision+1`, [input.characterId, entryId, image?.fileId ?? null]);
  }
  // Released only when no other entry, duplicate, system or campaign link keeps it.
  return releaseItemImages(client, [previous?.pinned_asset_id, previous?.asset_id]);
}

export function createCharacterPersistenceRepository(pool: Pool): CharacterPersistenceRepository {
  return {
    async loadExecution(input) {
      const result = await pool.query<ExecutionRow>(
        `SELECT execution_id, actor_id, command_kind, idempotency_key, input_hash, character_id,
                status, result_json, created_at, expires_at
           FROM character_command_executions
          WHERE actor_id = $1 AND command_kind = $2 AND idempotency_key = $3`,
        [input.actorId, input.commandKind, input.idempotencyKey],
      );
      const row = result.rows[0];
      return row === undefined ? null : toExecutionRecord(row);
    },

    async createCharacterTx(input) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const inserted = await client.query<CharacterRow>(
          `INSERT INTO characters (id, owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, 1, $6::jsonb, 'owner_only', 'active', $7, $7)
           RETURNING id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}`,
          [
            input.character.characterId,
            input.character.ownerId,
            input.character.systemVersionId,
            input.character.entityDefinitionId,
            input.character.name,
            JSON.stringify(input.character.state),
            input.character.createdAt,
          ],
        );
        const characterRow = requireRow(inserted.rows[0], "createCharacterTx");
        const extensions = sortExtensionRefs(input.character.extensions ?? []);
        await writeCharacterExtensions(client, characterRow.id, extensions);
        characterRow.extensions_json = extensions;
        await client.query(
          `INSERT INTO character_activity_events (character_id, character_revision, kind, payload_json, request_id)
           VALUES ($1, $2, $3, $4::jsonb, $5)`,
          [characterRow.id, characterRow.revision, input.activity.kind, JSON.stringify(input.activity.payloadJson), input.activity.requestId],
        );
        await client.query(
          `INSERT INTO character_audit_records (character_id, actor_id, kind, summary, request_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [characterRow.id, input.audit.actorId, input.audit.kind, input.audit.summary, input.audit.requestId],
        );
        await client.query(
          `INSERT INTO character_command_executions
             (actor_id, command_kind, idempotency_key, input_hash, character_id, execution_id, status, lease_expires_at, result_json, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'completed', now(), $7::jsonb, $8)`,
          [
            input.execution.actorId,
            input.execution.commandKind,
            input.execution.idempotencyKey,
            input.execution.inputHash,
            characterRow.id,
            input.execution.executionId,
            JSON.stringify(input.execution.resultJson),
            input.execution.expiresAt,
          ],
        );
        await client.query("COMMIT");
        return toCharacterRecord(characterRow);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    async duplicateCharacterTx(input) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const execResult = await client.query<{ status: string; result_json: unknown }>(
          `SELECT status, result_json FROM character_command_executions WHERE execution_id = $1 FOR UPDATE`,
          [input.executionId],
        );
        const execRow = execResult.rows[0];
        if (execRow === undefined) throw new Error("duplicateCharacterTx: execution row missing");
        if (execRow.status === "completed") {
          await client.query("COMMIT");
          return { kind: "already_completed", resultJson: execRow.result_json };
        }

        // I6 Task 5: lock the source and recheck standalone ownership
        // in-transaction. An adoption racing the pre-transaction snapshot
        // must deny instead of copying attached state into a personal
        // library sheet.
        const sourceResult = await client.query<CharacterRow>(
          `SELECT id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}
             FROM characters WHERE id = $1 FOR UPDATE`,
          [input.source.characterId],
        );
        const sourceRow = sourceResult.rows[0];
        if (sourceRow === undefined || sourceRow.owner_id !== input.source.actorId || sourceRow.campaign_id !== null) {
          await client.query("ROLLBACK");
          return { kind: "not_found" };
        }
        if (sourceRow.lifecycle === "archived") {
          await client.query("ROLLBACK");
          return { kind: "archived" };
        }
        if (sourceRow.revision !== input.source.expectedRevision) {
          await client.query("ROLLBACK");
          return { kind: "conflict", latestRevision: sourceRow.revision };
        }

        const inserted = await client.query<CharacterRow>(
          `INSERT INTO characters (id, owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, 1, $6::jsonb, 'owner_only', 'active', $7, $7)
           RETURNING id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}`,
          [
            input.duplicate.characterId,
            input.duplicate.ownerId,
            input.duplicate.systemVersionId,
            input.duplicate.entityDefinitionId,
            input.duplicate.name,
            JSON.stringify(input.duplicate.state),
            input.duplicate.createdAt,
          ],
        );
        const characterRow = requireRow(inserted.rows[0], "duplicateCharacterTx");
        // Design 6.8: the copy is built on the source's exact composition.
        await writeCharacterExtensions(client, characterRow.id, sourceRow.extensions_json);
        characterRow.extensions_json = sourceRow.extensions_json;
        // Source lock serializes portrait replacement with duplication. The new
        // character link owns access independently; immutable bytes are retained.
        await client.query(
          `INSERT INTO character_portraits(character_id, asset_id, description, revision)
           SELECT $1, asset_id, description, 1 FROM character_portraits WHERE character_id=$2 AND asset_id IS NOT NULL`,
          [characterRow.id, sourceRow.id],
        );
        await client.query(
          `INSERT INTO character_entry_images(character_id,entry_id,pinned_asset_id,asset_id,description,overridden,revision)
           SELECT $1,entry_id,pinned_asset_id,asset_id,description,overridden,CASE WHEN overridden THEN 1 ELSE 0 END
           FROM character_entry_images WHERE character_id=$2 AND entry_id=ANY($3::uuid[])`,
          [characterRow.id, sourceRow.id, Object.keys(input.duplicate.state.entries)],
        );
        await client.query(
          `INSERT INTO character_activity_events (character_id, character_revision, kind, payload_json, request_id)
           VALUES ($1, $2, $3, $4::jsonb, $5)`,
          [characterRow.id, characterRow.revision, input.activity.kind, JSON.stringify(input.activity.payloadJson), input.activity.requestId],
        );
        await client.query(
          `INSERT INTO character_audit_records (character_id, actor_id, kind, summary, request_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [characterRow.id, input.duplicate.ownerId, input.audit.kind, input.audit.summary, input.audit.requestId],
        );

        const record = toCharacterRecord(characterRow);
        const resultJson = input.buildResult({ record, controllers: [], scope: null });
        await client.query(
          `UPDATE character_command_executions
              SET status = 'completed', result_json = $1::jsonb, expires_at = $2
            WHERE execution_id = $3`,
          [JSON.stringify(resultJson), input.resultExpiresAt, input.executionId],
        );
        await client.query("COMMIT");
        return { kind: "applied", record, resultJson };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    async openOwnedCharacter(characterId, ownerId) {
      const result = await pool.query<CharacterRow>(
        `SELECT id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}
           FROM characters
          WHERE id = $1 AND owner_id = $2 AND campaign_id IS NULL`,
        [characterId, ownerId],
      );
      const row = result.rows[0];
      return row === undefined ? null : toCharacterRecord(row);
    },

    async loadPreviousComposition(characterId) {
      const result = await pool.query<{ previous_system_version_id: string | null; extensions_json: ExtensionRef[] }>(
        `SELECT previous_system_version_id,
                COALESCE((SELECT jsonb_agg(jsonb_build_object('extensionId', pe.extension_id, 'versionId', pe.extension_version_id) ORDER BY pe.extension_id)
                  FROM character_previous_extensions pe WHERE pe.character_id = characters.id), '[]'::jsonb) AS extensions_json
           FROM characters WHERE id = $1`,
        [characterId],
      );
      const row = result.rows[0];
      if (row === undefined || row.previous_system_version_id === null) return null;
      return { systemVersionId: row.previous_system_version_id, extensions: sortExtensionRefs(row.extensions_json) };
    },

    async loadCharacterScope(characterId) {
      const result = await pool.query<CharacterRow>(
        `SELECT id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}
           FROM characters
          WHERE id = $1`,
        [characterId],
      );
      const row = result.rows[0];
      if (row === undefined) return null;
      if (row.lifecycle !== "active" && row.lifecycle !== "archived") {
        throw new Error(`Unknown character lifecycle: ${row.lifecycle}`);
      }
      return {
        characterId: row.id,
        ownerId: row.owner_id,
        campaignId: row.campaign_id,
        placementGeneration: row.placement_generation,
        returnOwnerId: row.return_owner_id,
        revision: row.revision,
        lifecycle: row.lifecycle,
        systemVersionId: row.system_version_id,
      };
    },

    async loadCampaignAuthorization(characterId, actorId) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN READ ONLY");
        const charResult = await client.query<CharacterRow>(
          `SELECT id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}
             FROM characters
            WHERE id = $1`,
          [characterId],
        );
        const row = charResult.rows[0];
        if (row === undefined) {
          await client.query("ROLLBACK");
          return null;
        }
        const record = toCharacterRecord(row);
        let campaign: AttachedAuthorization["campaign"] = null;
        let membership: AttachedAuthorization["membership"] = null;
        let controllers: UserId[] = [];
        if (record.campaignId !== null) {
          const campaignResult = await client.query<{ id: string; status: string; roll_audience_default: string }>(
            `SELECT id, status, roll_audience_default FROM campaigns WHERE id = $1`,
            [record.campaignId],
          );
          const campaignRow = campaignResult.rows[0];
          if (campaignRow !== undefined) {
            campaign = {
              id: campaignRow.id,
              status: campaignRow.status,
              rollAudienceDefault: parseRollAudienceDefault(campaignRow.roll_audience_default),
            };
          }
          const membershipResult = await client.query<{
            role: string;
            status: string;
            generation: number;
          }>(
            `SELECT role, status, generation FROM campaign_members WHERE campaign_id = $1 AND user_id = $2`,
            [record.campaignId, actorId],
          );
          const membershipRow = membershipResult.rows[0];
          if (
            membershipRow !== undefined
            && (membershipRow.role === "owner" || membershipRow.role === "co_gm" || membershipRow.role === "player")
            && (membershipRow.status === "active" || membershipRow.status === "removed")
          ) {
            membership = {
              campaignId: record.campaignId,
              userId: actorId,
              role: membershipRow.role,
              status: membershipRow.status,
              generation: membershipRow.generation,
            };
          }
          const controllersResult = await client.query<{ user_id: string }>(
            `SELECT user_id FROM character_controllers WHERE character_id = $1 ORDER BY user_id`,
            [characterId],
          );
          controllers = controllersResult.rows.map((entry) => entry.user_id);
        }
        await client.query("COMMIT");
        return { record, campaign, membership, controllers };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    async listOwnedCharactersPage(ownerId, page) {
      const params: unknown[] = [ownerId, page.limit];
      let cursorClause = "";
      if (page.cursor !== null) {
        params.push(page.cursor.updatedAt, page.cursor.characterId);
        cursorClause = "AND (updated_at, id) < ($3, $4)";
      }
      const result = await pool.query<CharacterRow & { updated_at_cursor: string }>(
        `SELECT id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id,
                name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN},
                to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at_cursor
           FROM characters
          WHERE owner_id = $1 AND campaign_id IS NULL ${cursorClause}
          ORDER BY updated_at DESC, id DESC
          LIMIT $2`,
        params,
      );
      return result.rows.map((row) => ({ ...toCharacterRecord(row), updatedAtCursor: row.updated_at_cursor }));
    },

    async loadCampaignRollOptions({ source, member, targetEntityIds, includeRolls }) {
      const { rows: [options] } = await pool.query<CampaignRollOptions>(
        `WITH access AS (
           SELECT c.campaign_id FROM characters c
           JOIN campaigns cp ON cp.id = c.campaign_id AND cp.status = 'active'
           JOIN campaign_members m ON m.campaign_id = cp.id AND m.user_id = $1
           WHERE c.id = $3 AND c.campaign_id = $4 AND c.revision = $5
             AND c.placement_generation = $6 AND c.lifecycle = 'active'
             AND m.status = 'active' AND m.generation = $7
             AND (m.role IN ('owner','co_gm')) = $2::boolean
             AND ($2::boolean OR EXISTS (
               SELECT 1 FROM character_controllers cc WHERE cc.character_id = c.id AND cc.user_id = $1
             ))
         )
         SELECT ARRAY(
           SELECT jsonb_build_object('characterId', id, 'name', name)
           FROM characters WHERE campaign_id = access.campaign_id
             AND lifecycle = 'active' AND system_version_id = $8 AND entity_definition_id = ANY($9::text[])
             AND (SELECT ${CHARACTER_EXTENSIONS_COLUMN}) = $10::jsonb
           ORDER BY name, id LIMIT 100
         ) AS targets,
         ARRAY(
           SELECT jsonb_build_object('rollId', r.id, 'output', r.rendered_output)
           FROM character_rolls r WHERE $11::boolean AND r.scope_campaign_id = access.campaign_id
             AND ${ROLL_VISIBILITY_PREDICATE}
             AND NOT EXISTS (
               SELECT 1 FROM character_rolls child WHERE child.responds_to_roll_id = r.id
                 AND child.actor_id = $1 AND COALESCE(child.push_attempt, 0) = 0
             )
           ORDER BY r.occurred_at DESC, r.id DESC LIMIT 50
         ) AS rolls FROM access`,
        [member.userId, isTxManager(member.role), source.characterId, source.campaignId, source.revision,
          source.placementGeneration, member.generation, source.systemVersionId, targetEntityIds ?? [],
          JSON.stringify(source.extensions), includeRolls],
      );
      return options ?? null;
    },

    async loadDeckCounts(owner) {
      const { rows } = await pool.query<{ deck_id: string; remaining_json: string[] }>(
        `SELECT deck_id, remaining_json FROM deck_states WHERE ${owner.campaignId === null ? "character_id" : "campaign_id"} = $1`,
        [owner.campaignId ?? owner.characterId],
      );
      return new Map(rows.map(row => [row.deck_id, row.remaining_json]));
    },

    async applyCommandTx(transaction) {
      const client = await pool.connect();
      try {
        // Entry commands may release item art, which needs READ COMMITTED (design 7.8).
        await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        const execResult = await client.query<{ status: string; result_json: unknown }>(
          `SELECT status, result_json FROM character_command_executions WHERE execution_id = $1 FOR UPDATE`,
          [transaction.executionId],
        );
        const execRow = execResult.rows[0];
        if (execRow === undefined) throw new Error("applyCommandTx: execution row missing");
        if (execRow.status === "completed") {
          await client.query("COMMIT");
          return { kind: "already_completed", resultJson: execRow.result_json };
        }

        if (transaction.campaign !== undefined) {
          return await applyCommandCampaignTx(client, transaction, transaction.campaign.campaignId);
        }

        // I6 Task 8: standalone commits accept only `owner_only`/omitted and
        // retain existing behavior. The module validates before claim; this
        // second layer holds even if that check ever widens.
        // Deliberately `not_found` (not `bad_request`): persistence outcomes carry no validation variant, so this unreachable fail-closed denial collapses exactly like a foreign id.
        if ("selection" in transaction) throw new Error("Campaign roll context requires a campaign transaction.");

        const charResult = await client.query<CharacterRow>(
          `SELECT id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}
             FROM characters WHERE id = $1 FOR UPDATE`,
          [transaction.characterId],
        );
        const charRow = charResult.rows[0];
        if (charRow === undefined || charRow.owner_id !== transaction.actorId || charRow.campaign_id !== null) {
          await client.query("ROLLBACK");
          return { kind: "not_found" };
        }
        if (charRow.lifecycle === "archived") {
          await client.query("ROLLBACK");
          return { kind: "archived" };
        }
        if (charRow.revision !== transaction.expectedRevision) {
          const latestRevision = charRow.revision;
          await client.query("ROLLBACK");
          return { kind: "conflict", latestRevision };
        }
        let input: ApplyCommandInput;
        if ("deck" in transaction) {
          const resolved = await resolveDeckTransaction(client, transaction, toCharacterRecord(charRow), { characterId: charRow.id });
          if (!resolved.ok) {
            await client.query("ROLLBACK");
            return resolved.outcome;
          }
          input = resolved.value;
        } else {
          input = transaction;
        }
        const standaloneRequested = input.rollAudience?.requested ?? null;
        if (standaloneRequested !== null && standaloneRequested !== "owner_only") {
          await client.query("ROLLBACK");
          return { kind: "not_found" };
        }

        if(input.precondition){const error=await input.precondition(client);if(error){await client.query("ROLLBACK");return {kind:"precondition_failed",error};}}
        const pushCommit=await preparePushCommit(client,input,toCharacterRecord(charRow),"owner_only",null);
        if(!pushCommit.ok){await client.query("ROLLBACK");return {kind:"precondition_failed",error:pushCommit.error};}
        let updatedRow = charRow;
        if (input.stateChanged) {
          const updated = await client.query<CharacterRow>(
            `UPDATE characters
                SET state_json = $1::jsonb, revision = revision + 1, updated_at = now()
              WHERE id = $2
              RETURNING id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}`,
            [JSON.stringify(input.nextState), input.characterId],
          );
          updatedRow = requireRow(updated.rows[0], "applyCommandTx.update");
        }
        const releasedArt = await syncEntryImages(client, input);

        let rollId: string | null = null;
        if(input.roll?.push&&pushCommit.value){rollId=await insertPushRoll(client,input,pushCommit.value);}
        else if (input.roll !== null) {
          const insertedRoll = await client.query<{ id: string }>(
            `INSERT INTO character_rolls
               (character_id, actor_id, action_id, execution_id, expression, dice_json, bindings_json, total, rendered_output, audience, request_id, breakdown_json)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11, $12::jsonb)
             RETURNING id`,
            [
              updatedRow.id,
              input.actorId,
              input.roll.actionId,
              input.executionId,
              input.roll.expression,
              JSON.stringify(input.roll.dice),
              JSON.stringify(input.roll.bindings),
              input.roll.total,
              input.roll.output,
              input.roll.audience,
              input.activity.requestId,
              JSON.stringify(input.roll.breakdown),
            ],
          );
          rollId = requireRow(insertedRoll.rows[0], "applyCommandTx.roll").id;
        }
        await storeDeckState(client, { characterId: charRow.id }, input.deckState);

        await client.query(
          `INSERT INTO character_activity_events (character_id, character_revision, kind, payload_json, roll_id, request_id)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6)`,
          [
            updatedRow.id,
            updatedRow.revision,
            input.activity.kind,
            JSON.stringify(input.activity.payloadJson),
            rollId,
            input.activity.requestId,
          ],
        );

        const record = toCharacterRecord(updatedRow);
        // I6 Task 8: standalone rolls are always `owner_only`; the composed
        // receipt roll carries it explicitly.
        const resultJson = input.buildResult({
          record,
          controllers: [],
          scope: null,
          rollId,
          rollAudience: input.roll === null ? null : "owner_only",
        });
        await client.query(
          `UPDATE character_command_executions
              SET status = 'completed', result_json = $1::jsonb, expires_at = $2
            WHERE execution_id = $3`,
          [JSON.stringify(resultJson), input.resultExpiresAt, input.executionId],
        );
        await client.query("COMMIT");
        await removeReleasedItemImages(releasedArt);
        return { kind: "applied", record, resultJson };
      } catch (error) {
        await client.query("ROLLBACK");
        const constraint=error as {code?:string;constraint?:string};
        if(constraint.code==="23505"&&["character_rolls_one_push_child","character_rolls_push_attempt"].includes(constraint.constraint??""))return {kind:"precondition_failed",error:{code:"conflict",message:"This roll already has a push. Review its child before continuing.",pushReason:"parent_consumed",latestRevision:transaction.expectedRevision}};
        throw error;
      } finally {
        client.release();
      }
    },

    async applyManagementCommandTx(input) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const execResult = await client.query<{ status: string; result_json: unknown }>(
          `SELECT status, result_json FROM character_command_executions WHERE execution_id = $1 FOR UPDATE`,
          [input.executionId],
        );
        const execRow = execResult.rows[0];
        if (execRow === undefined) throw new Error("applyManagementCommandTx: execution row missing");
        if (execRow.status === "completed") {
          await client.query("COMMIT");
          return { kind: "already_completed", resultJson: execRow.result_json };
        }

        if (input.campaign !== undefined) {
          return await applyManagementCampaignTx(
            client,
            input,
            input.campaign.campaignId,
            input.campaign.requireManager,
          );
        }

        const charResult = await client.query<CharacterRow>(
          `SELECT id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}
             FROM characters WHERE id = $1 FOR UPDATE`,
          [input.characterId],
        );
        const charRow = charResult.rows[0];
        if (charRow === undefined || charRow.owner_id !== input.actorId) {
          await client.query("ROLLBACK");
          return { kind: "not_found" };
        }
        if (charRow.revision !== input.expectedRevision) {
          const latestRevision = charRow.revision;
          await client.query("ROLLBACK");
          return { kind: "conflict", latestRevision };
        }

        if (input.mutation.kind === "transferOwnership") {
          const destination = await client.query(`SELECT 1 FROM users WHERE id = $1`, [input.mutation.toUserId]);
          if (destination.rows[0] === undefined) {
            await client.query("ROLLBACK");
            return { kind: "invalid_target" };
          }
        }

        let updated: { rows: CharacterRow[] };
        switch (input.mutation.kind) {
          case "rename":
            updated = await client.query<CharacterRow>(
              `UPDATE characters SET name = $1, revision = revision + 1, updated_at = now()
                WHERE id = $2
              RETURNING id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}`,
              [input.mutation.name, input.characterId],
            );
            break;
          case "transferOwnership":
            updated = await client.query<CharacterRow>(
              `UPDATE characters SET owner_id = $1, revision = revision + 1, updated_at = now()
                WHERE id = $2
              RETURNING id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}`,
              [input.mutation.toUserId, input.characterId],
            );
            break;
          case "archive":
            updated = await client.query<CharacterRow>(
              `UPDATE characters SET lifecycle = 'archived', archived_at = now(), revision = revision + 1, updated_at = now()
                WHERE id = $1
              RETURNING id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}`,
              [input.characterId],
            );
            break;
          case "recover":
            updated = await client.query<CharacterRow>(
              `UPDATE characters SET lifecycle = 'active', archived_at = null, revision = revision + 1, updated_at = now()
                WHERE id = $1
              RETURNING id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}`,
              [input.characterId],
            );
            break;
          case "changeVersion": {
            const mutation = input.mutation;
            const stored = { systemVersionId: charRow.system_version_id, extensions: charRow.extensions_json ?? [] };
            if (!sameComposition(stored, mutation.from) || charRow.campaign_id !== null) {
              await client.query("ROLLBACK");
              return { kind: "conflict", latestRevision: charRow.revision };
            }
            await writeCharacterExtensions(client, input.characterId, sortExtensionRefs(mutation.to.extensions));
            await client.query("DELETE FROM character_previous_extensions WHERE character_id = $1", [input.characterId]);
            for (const ref of mutation.previous?.extensions ?? []) {
              await client.query(
                "INSERT INTO character_previous_extensions (character_id, extension_id, extension_version_id) VALUES ($1, $2, $3)",
                [input.characterId, ref.extensionId, ref.versionId],
              );
            }
            updated = await client.query<CharacterRow>(
              `UPDATE characters
                  SET system_version_id = $1, previous_system_version_id = $2, state_json = $3::jsonb,
                      revision = revision + 1, updated_at = now()
                WHERE id = $4
              RETURNING id, owner_id, campaign_id, placement_generation, return_owner_id, system_version_id, entity_definition_id, name, revision, state_json, visibility, lifecycle, archived_at, created_at, updated_at, ${CHARACTER_EXTENSIONS_COLUMN}`,
              [mutation.to.systemVersionId, mutation.previous?.systemVersionId ?? null, JSON.stringify(mutation.nextState), input.characterId],
            );
            await repinEntryImages(client, input.characterId, mutation.nextState.entries, mutation.repinEntryIds);
            break;
          }
        }
        const updatedRow = requireRow(updated.rows[0], "applyManagementCommandTx.update");

        await client.query(
          `INSERT INTO character_activity_events (character_id, character_revision, kind, payload_json, request_id)
           VALUES ($1, $2, $3, $4::jsonb, $5)`,
          [updatedRow.id, updatedRow.revision, input.activity.kind, JSON.stringify(input.activity.payloadJson), input.activity.requestId],
        );
        await client.query(
          `INSERT INTO character_audit_records (character_id, actor_id, kind, summary, request_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [updatedRow.id, input.actorId, input.audit.kind, input.audit.summary, input.audit.requestId],
        );

        const record = toCharacterRecord(updatedRow);
        const resultJson = input.buildResult({ record, controllers: [], scope: null });
        await client.query(
          `UPDATE character_command_executions
              SET status = 'completed', result_json = $1::jsonb, expires_at = $2
            WHERE execution_id = $3`,
          [JSON.stringify(resultJson), input.resultExpiresAt, input.executionId],
        );
        await client.query("COMMIT");
        return { kind: "applied", record, resultJson };
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },

    async listActivityPage(characterId, page, scope) {
      // I6 Task 5 history scoping: standalone reads see only unscoped
      // (personal) events, attached reads only their campaign's events.
      // Pre-adoption personal history stays hidden while attached and
      // returns after detachment; campaign history never relabels into the
      // personal scope. The LEFT JOIN carries the roll's authorship/audience
      // so the read layer can redact `rollId` for out-of-audience sheet
      // readers (fix round 1). New grouped-roll details are admitted by the
      // module only when that same audience check permits the roll ID.
      const rowShape = `e.id, e.character_revision, e.kind, e.payload_json, e.roll_id, e.request_id,
             e.occurred_at, to_char(e.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS occurred_at_cursor,
             COALESCE(r.audience_actor_id,r.actor_id) AS roll_actor_id, r.audience AS roll_audience,
             r.action_id, r.expression, r.dice_json, r.bindings_json, r.total, r.rendered_output, r.breakdown_json, r.push_result_json, r.target_character_id, r.responds_to_roll_id`;
      type ActivityRowShape = {
        id: string;
        character_revision: number;
        kind: string;
        payload_json: unknown;
        roll_id: string | null;
        request_id: string;
        occurred_at: Date;
        occurred_at_cursor: string;
        roll_actor_id: string | null;
        roll_audience: string | null;
        action_id: string; expression: string; dice_json: NormalizedRoll["dice"];
        bindings_json: NormalizedRoll["bindings"]; total: number; rendered_output: string;
        breakdown_json: NormalizedRoll["breakdown"] | null;
        push_result_json: NormalizedRoll["push"] | null;
        target_character_id: string | null;
        responds_to_roll_id: string | null;
      };
      const scopeValue = scope?.scopeCampaignId;
      const filters: string[] = [`e.character_id = $1`];
      const params: unknown[] = [characterId];
      if (page.cursor !== null) {
        params.push(page.cursor.occurredAtText, page.cursor.id);
        filters.push(`(e.occurred_at, e.id) < ($2::timestamptz, $3)`);
      }
      if (scopeValue !== undefined) {
        if (scopeValue === null) {
          filters.push(`e.scope_campaign_id IS NULL`);
        } else {
          params.push(scopeValue);
          filters.push(`e.scope_campaign_id = $${params.length}`);
        }
      }
      params.push(page.limit);
      const rows = await pool.query<ActivityRowShape>(
        `SELECT ${rowShape}
           FROM character_activity_events e
           LEFT JOIN character_rolls r ON r.id = e.roll_id
          WHERE ${filters.join(" AND ")}
          ORDER BY e.occurred_at DESC, e.id DESC
          LIMIT $${params.length}`,
        params,
      );
      return rows.rows.map((row) => ({
        id: row.id,
        characterRevision: row.character_revision,
        kind: row.kind,
        payloadJson: row.payload_json,
        rollId: row.roll_id,
        requestId: row.request_id,
        occurredAt: row.occurred_at,
        cursorText: row.occurred_at_cursor,
        rollActorId: row.roll_actor_id,
        rollAudience: parseRollAudienceOrNull(row.roll_audience),
        ...(row.breakdown_json == null ? {} : {roll: {
          actionId: row.action_id, expression: row.expression, dice: row.dice_json,bindings: row.bindings_json,
          total: row.total, output: row.rendered_output, audience: parseRollAudienceOrNull(row.roll_audience)!,
          breakdown: row.breakdown_json,
          ...(row.target_character_id ? { targetCharacterId: row.target_character_id } : {}),
          ...(row.responds_to_roll_id ? { respondsTo: row.responds_to_roll_id } : {}),
          ...(row.push_result_json?{push:row.push_result_json}:{}),
        }}),
      }));
    },

    async recordAudit(input) {
      await pool.query(
        `INSERT INTO character_audit_records (character_id, actor_id, kind, summary, request_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [input.characterId, input.actorId, input.kind, input.summary, input.requestId],
      );
    },

    async finalizeExecutionError(input) {
      await pool.query(
        `UPDATE character_command_executions
            SET status = 'completed', result_json = $1::jsonb, expires_at = $2
          WHERE execution_id = $3 AND status = 'pending'`,
        [JSON.stringify(input.resultJson), input.expiresAt, input.executionId],
      );
    },

    async changedDefinitionIdsSinceRevision(characterId, sinceRevision, scope) {
      const scopeValue = scope?.scopeCampaignId;
      const params: unknown[] = [characterId, sinceRevision];
      let scopeClause = "";
      if (scopeValue !== undefined) {
        if (scopeValue === null) {
          scopeClause = " AND scope_campaign_id IS NULL";
        } else {
          params.push(scopeValue);
          scopeClause = ` AND scope_campaign_id = $${params.length}`;
        }
      }
      const result = await pool.query<{ id: string; payload_json: unknown; occurred_at_cursor: string }>(
        `SELECT id, payload_json, to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS occurred_at_cursor
          FROM character_activity_events
          WHERE character_id = $1 AND character_revision > $2${scopeClause}
          ORDER BY character_revision ASC`,
        params,
      );
      const ids = new Set<DefinitionId>();
      for (const row of result.rows) {
        const payload = row.payload_json as { changedDefinitionIds?: unknown };
        if (Array.isArray(payload?.changedDefinitionIds)) {
          for (const id of payload.changedDefinitionIds) {
            if (typeof id === "string") ids.add(id);
          }
        }
      }
      const lastRow = result.rows[result.rows.length - 1];
      const latestActivity =
        lastRow === undefined ? null : { id: lastRow.id, occurredAtText: lastRow.occurred_at_cursor };
      return { changedDefinitionIds: [...ids], latestActivity };
    },
  };
}

function toCharacterRecord(row: CharacterRow): CharacterRecord {
  return {
    characterId: row.id,
    ownerId: row.owner_id,
    campaignId: row.campaign_id,
    placementGeneration: row.placement_generation,
    returnOwnerId: row.return_owner_id,
    systemVersionId: row.system_version_id,
    extensions: row.extensions_json ?? [],
    entityDefinitionId: row.entity_definition_id,
    name: row.name,
    revision: row.revision,
    state: row.state_json as RuntimeStateV1,
    visibility: "owner_only",
    lifecycle: row.lifecycle as CharacterLifecycle,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toExecutionRecord(row: ExecutionRow): CharacterExecutionRecord {
  return {
    executionId: row.execution_id,
    actorId: row.actor_id,
    commandKind: row.command_kind,
    idempotencyKey: row.idempotency_key,
    inputHash: row.input_hash,
    characterId: row.character_id,
    status: row.status as "pending" | "completed",
    resultJson: row.result_json,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

function requireRow<T>(row: T | undefined, where: string): T {
  if (row === undefined) throw new Error(`${where} returned no row`);
  return row;
}

/** I6 Task 5: campaign lock for character write transactions (campaign → character order). */
async function lockCampaignForWrite(
  client: PoolClient,
  campaignId: string,
): Promise<{ id: string; status: string; rollAudienceDefault: RollAudience } | null> {
  const result = await client.query<{ id: string; status: string; roll_audience_default: string }>(
    `SELECT id, status, roll_audience_default FROM campaigns WHERE id = $1 FOR UPDATE`,
    [campaignId],
  );
  const row = result.rows[0] ?? null;
  if (row === null) return null;
  return { id: row.id, status: row.status, rollAudienceDefault: parseRollAudienceDefault(row.roll_audience_default) };
}

/** I6 Task 8: storage CHECK guarantees the vocabulary; fail closed here. */
function parseRollAudienceDefault(value: string): RollAudience {
  if (value === "owner_only" || value === "gm_only" || value === "campaign") return value;
  throw new Error(`Unknown roll audience default: ${value}`);
}

/** I6 Task 8 fix: nullable audience from the activity LEFT JOIN; NULL means no roll. Fail closed (null) on unknown values. */
function parseRollAudienceOrNull(value: string | null): RollAudience | null {
  if (value === null) return null;
  if (value === "owner_only" || value === "gm_only" || value === "campaign") return value;
  return null;
}

async function loadTxMembership(
  client: PoolClient,
  campaignId: string,
  userId: string,
): Promise<{ role: string; status: string; generation: number } | null> {
  const result = await client.query<{ role: string; status: string; generation: number }>(
    `SELECT role, status, generation FROM campaign_members WHERE campaign_id = $1 AND user_id = $2`,
    [campaignId, userId],
  );
  return result.rows[0] ?? null;
}

async function loadTxControllers(client: PoolClient, characterId: string): Promise<UserId[]> {
  const result = await client.query<{ user_id: string }>(
    `SELECT user_id FROM character_controllers WHERE character_id = $1 ORDER BY user_id`,
    [characterId],
  );
  return result.rows.map((row) => row.user_id);
}

function isTxManager(role: string): boolean {
  return role === "owner" || role === "co_gm";
}
