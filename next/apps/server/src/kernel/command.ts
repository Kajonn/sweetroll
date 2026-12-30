import type { PoolClient } from "pg";
import type { Queryable } from "../platform/database.ts";
import { type TransactionPool, withTransaction } from "../platform/transactions.ts";
import { type Announcement, announce } from "./changes.ts";
import { type Access, allows, type Principal } from "./principal.ts";
import {
  findReceipt,
  inputHash,
  isValidIdempotencyKey,
  lockReceiptKey,
  RECEIPT_TTL_MS,
  type ReceiptKey,
  storeReceipt,
} from "./receipts.ts";
import { type ActivityEntry, type AuditEntry, appendActivity, appendAudit } from "./records.ts";

// Every write in the application goes through `runCommand`, in one short
// transaction: replay check, load with a row lock, policy, revision check, a
// pure decision, save, audit, activity, receipt and change notification.

export type CommandMeta = {
  /** Chosen by the client; a retry with the same key and input replays the result. */
  readonly idempotencyKey?: string;
  /** The revision the client last read; a different current revision is a conflict. */
  readonly expectedRevision?: number;
  readonly requestId: string;
};

export type DecideContext = { readonly principal: Principal; readonly now: Date };

/** Codes a feature may reject a command with; `not_found` when it names something that is not there. */
export type RejectionCode =
  | "bad_request"
  | "conflict"
  | "unprocessable"
  | "forbidden"
  | "too_large"
  | "not_found";

export type Rejection = {
  readonly ok: false;
  readonly code: RejectionCode;
  readonly message: string;
  readonly details?: unknown;
};

export type Decision<Change, Result> =
  | Rejection
  | {
      readonly ok: true;
      readonly change: Change;
      /** Returned to the caller and stored for replay, so it must be plain JSON. */
      readonly result: Result;
      readonly audit?: readonly AuditEntry[];
      readonly activity?: readonly ActivityEntry[];
      /** What the open event streams hear, and who of them. */
      readonly announce?: readonly Announcement[];
    };

export type Feature<Command, Aggregate, Change, Result> = {
  /** Stable name, stored with the receipt and part of the input hash. */
  readonly kind: string;
  readonly scope: Access;
  /**
   * `optional` for a command that a retry can safely repeat: without a key it
   * runs again and keeps no receipt. Every other command requires a key.
   */
  readonly idempotency?: "optional";
  /**
   * `while_allowed` for a command whose result a person may lose the right to:
   * a retry gets the stored result only while they could still give the
   * command. Without it a retry always gets the result.
   */
  readonly replay?: "while_allowed";
  /**
   * What a retry must send again, when the command also carries something
   * prepared for it, such as a compiled package. The whole command by default.
   */
  receiptInput?(command: Command): unknown;
  /** Reads the aggregate with `SELECT ... FOR UPDATE`; `undefined` when it does not exist. */
  load(tx: PoolClient, command: Command, principal: Principal): Promise<Aggregate | undefined>;
  /** False hides the aggregate: the caller gets `not_found`, as if it did not exist. */
  canAccess(principal: Principal, aggregate: Aggregate): boolean;
  /** Present when the aggregate has a revision the client must name. */
  revision?(aggregate: Aggregate): number;
  /** Pure: no I/O, no clock, no randomness beyond what the context and command carry. */
  decide(aggregate: Aggregate, command: Command, context: DecideContext): Decision<Change, Result>;
  /**
   * Writes the change. A rule that only the database can check, such as a
   * quota, may still reject the command here; everything is rolled back.
   */
  save(tx: PoolClient, aggregate: Aggregate, change: Change): Promise<Rejection | undefined | void>;
};

export type CommandFailureCode =
  | RejectionCode
  | "idempotency_mismatch"
  | "insufficient_scope"
  | "temporarily_unavailable";

export type CommandResult<Result> =
  | { readonly ok: true; readonly result: Result; readonly replayed: boolean }
  | {
      readonly ok: false;
      readonly code: CommandFailureCode;
      readonly message: string;
      readonly details?: unknown;
    };

export type Kernel = { readonly pool: TransactionPool; readonly now?: () => Date };

export type CommandFailure = CommandResult<never> & { readonly ok: false };

export function failure(code: CommandFailureCode, message: string, details?: unknown): CommandFailure {
  return details === undefined ? { ok: false, code, message } : { ok: false, code, message, details };
}

export function reject(code: RejectionCode, message: string, details?: unknown): Rejection {
  return details === undefined ? { ok: false, code, message } : { ok: false, code, message, details };
}

/** The refusal of a command that names a revision someone else has moved. */
export const staleRevision = (latestRevision: number | null): Rejection =>
  reject("conflict", "Someone else changed this first. Reload and try again.", { latestRevision });

/** Carries a rejection out of the transaction, so that it rolls back. */
class Rejected extends Error {
  readonly failure: CommandFailure;
  constructor(rejection: Rejection) {
    super(rejection.message);
    this.failure = failure(rejection.code, rejection.message, rejection.details);
  }
}

type Receipt = { readonly key: ReceiptKey; readonly hash: string };

type FeatureHead = {
  readonly kind: string;
  readonly scope: Access;
  readonly idempotency?: "optional";
};

/** Checks what every command needs before the database is asked: the scope and the key. */
function admit(
  feature: FeatureHead,
  principal: Principal,
  receiptInput: unknown,
  meta: CommandMeta,
): { ok: true; receipt: Receipt | undefined } | CommandFailure {
  if (!allows(principal, feature.scope)) {
    if (feature.scope === "session") {
      return failure("forbidden", "This change needs a browser session, not an API token.");
    }
    return failure("insufficient_scope", `This token lacks the ${feature.scope} scope.`, {
      scope: feature.scope,
    });
  }
  const { idempotencyKey } = meta;
  if (idempotencyKey === undefined && feature.idempotency === "optional")
    return { ok: true, receipt: undefined };
  if (idempotencyKey === undefined || !isValidIdempotencyKey(idempotencyKey)) {
    return failure("bad_request", "The idempotency key must be 1 to 200 characters and not blank.");
  }
  return {
    ok: true,
    receipt: {
      key: { userId: principal.userId, idempotencyKey },
      hash: inputHash(feature.kind, {
        command: receiptInput,
        expectedRevision: meta.expectedRevision ?? null,
      }),
    },
  };
}

async function replay(tx: Queryable, receipt: Receipt): Promise<CommandResult<unknown> | undefined> {
  const stored = await findReceipt(tx, receipt.key);
  if (stored === undefined) return undefined;
  if (stored.inputHash !== receipt.hash) {
    return failure("idempotency_mismatch", "This idempotency key was already used with different input.");
  }
  return { ok: true, result: stored.result, replayed: true };
}

/**
 * The answer that `runCommand` would replay, if the command already ran. For
 * commands that prepare something costly first: a retry then costs nothing
 * and still succeeds after what it prepared from has changed. `receiptInput`
 * is what the feature's own `receiptInput` returns.
 */
export async function findReplay<Result>(
  kernel: { readonly pool: Queryable },
  feature: FeatureHead,
  principal: Principal,
  receiptInput: unknown,
  meta: CommandMeta,
): Promise<CommandResult<Result> | undefined> {
  const admitted = admit(feature, principal, receiptInput, meta);
  if (!admitted.ok) return admitted;
  if (admitted.receipt === undefined) return undefined;
  return (await replay(kernel.pool, admitted.receipt)) as CommandResult<Result> | undefined;
}

/**
 * Runs one command. A rejection writes nothing and is not stored, so a retry
 * after the cause is fixed runs again. A thrown error rolls everything back,
 * including the receipt, and is rethrown.
 */
export async function runCommand<Command, Aggregate, Change, Result>(
  kernel: Kernel,
  feature: Feature<Command, Aggregate, Change, Result>,
  principal: Principal,
  command: Command,
  meta: CommandMeta,
): Promise<CommandResult<Result>> {
  const admitted = admit(feature, principal, feature.receiptInput?.(command) ?? command, meta);
  if (!admitted.ok) return admitted;
  const { receipt } = admitted;

  return withTransaction(kernel.pool, async (tx) => {
    let answered: CommandResult<Result> | undefined;
    if (receipt !== undefined) {
      await lockReceiptKey(tx, receipt.key);
      const replayed = await replay(tx, receipt);
      if (replayed !== undefined && (!replayed.ok || feature.replay === undefined)) {
        return replayed as CommandResult<Result>;
      }
      answered = replayed as CommandResult<Result> | undefined;
    }

    const aggregate = await feature.load(tx, command, principal);
    if (aggregate === undefined || !feature.canAccess(principal, aggregate)) {
      return failure("not_found", "Not found.");
    }
    if (answered !== undefined) return answered;
    if (meta.expectedRevision !== undefined) {
      if (!feature.revision) return failure("bad_request", "This command does not take a revision.");
      const current = feature.revision(aggregate);
      if (current !== meta.expectedRevision) return staleRevision(current);
    }

    const now = kernel.now?.() ?? new Date();
    const decision = feature.decide(aggregate, command, { principal, now });
    if (!decision.ok) return failure(decision.code, decision.message, decision.details);

    // Serialize once: the receipt stores exactly what the first caller gets.
    const resultJson = JSON.stringify(decision.result) ?? "null";
    const rejected = await feature.save(tx, aggregate, decision.change);
    if (rejected !== undefined) throw new Rejected(rejected);
    await appendAudit(tx, principal, meta.requestId, decision.audit ?? []);
    await appendActivity(tx, principal, meta.requestId, decision.activity ?? []);
    if (receipt !== undefined) {
      await storeReceipt(tx, receipt.key, {
        kind: feature.kind,
        inputHash: receipt.hash,
        resultJson,
        expiresAt: new Date(now.getTime() + RECEIPT_TTL_MS),
      });
    }
    await announce(tx, decision.announce ?? []);
    return { ok: true as const, result: JSON.parse(resultJson) as Result, replayed: false };
  }).catch((error: unknown) => {
    if (error instanceof Rejected) return error.failure;
    throw error;
  });
}
