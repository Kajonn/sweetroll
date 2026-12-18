import type { PoolClient } from "pg";
import { type TransactionPool, withTransaction } from "../platform/transactions.ts";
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
import { type ActivityEntry, type AuditEntry, appendActivity, appendAudit, notifyTopics } from "./records.ts";

// Every write in the application goes through `runCommand`, in one short
// transaction: replay check, load with a row lock, policy, revision check, a
// pure decision, save, audit, activity, receipt and change notification.

export type CommandMeta = {
  /** Chosen by the client; a retry with the same key and input replays the result. */
  readonly idempotencyKey: string;
  /** The revision the client last read; a different current revision is a conflict. */
  readonly expectedRevision?: number;
  readonly requestId: string;
};

export type DecideContext = { readonly principal: Principal; readonly now: Date };

/** Codes a feature may reject a command with. */
export type RejectionCode = "bad_request" | "conflict" | "unprocessable" | "forbidden";

export type Decision<Change, Result> =
  | { readonly ok: false; readonly code: RejectionCode; readonly message: string; readonly details?: unknown }
  | {
      readonly ok: true;
      readonly change: Change;
      /** Returned to the caller and stored for replay, so it must be plain JSON. */
      readonly result: Result;
      readonly audit?: readonly AuditEntry[];
      readonly activity?: readonly ActivityEntry[];
      /** Change topics, such as `character:<id>`, that open event streams should refetch. */
      readonly topics?: readonly string[];
    };

export type Feature<Command, Aggregate, Change, Result> = {
  /** Stable name, stored with the receipt and part of the input hash. */
  readonly kind: string;
  readonly scope: Access;
  /** Reads the aggregate with `SELECT ... FOR UPDATE`; `undefined` when it does not exist. */
  load(tx: PoolClient, command: Command, principal: Principal): Promise<Aggregate | undefined>;
  /** False hides the aggregate: the caller gets `not_found`, as if it did not exist. */
  canAccess(principal: Principal, aggregate: Aggregate): boolean;
  /** Present when the aggregate has a revision the client must name. */
  revision?(aggregate: Aggregate): number;
  /** Pure: no I/O, no clock, no randomness beyond what the context and command carry. */
  decide(aggregate: Aggregate, command: Command, context: DecideContext): Decision<Change, Result>;
  save(tx: PoolClient, aggregate: Aggregate, change: Change): Promise<void>;
};

export type CommandFailureCode = RejectionCode | "not_found" | "idempotency_mismatch";

export type CommandResult<Result> =
  | { readonly ok: true; readonly result: Result; readonly replayed: boolean }
  | {
      readonly ok: false;
      readonly code: CommandFailureCode;
      readonly message: string;
      readonly details?: unknown;
    };

export type Kernel = { readonly pool: TransactionPool; readonly now?: () => Date };

function failure(code: CommandFailureCode, message: string, details?: unknown): CommandResult<never> {
  return details === undefined ? { ok: false, code, message } : { ok: false, code, message, details };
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
  if (!allows(principal, feature.scope)) {
    const message =
      feature.scope === "session"
        ? "This change needs a browser session, not an API token."
        : `This token lacks the ${feature.scope} scope.`;
    return failure("forbidden", message, { scope: feature.scope });
  }
  if (!isValidIdempotencyKey(meta.idempotencyKey)) {
    return failure("bad_request", "The idempotency key must be 1 to 200 printable ASCII characters.");
  }
  const key: ReceiptKey = { userId: principal.userId, idempotencyKey: meta.idempotencyKey };
  const hash = inputHash(feature.kind, { command, expectedRevision: meta.expectedRevision ?? null });

  return withTransaction(kernel.pool, async (tx) => {
    await lockReceiptKey(tx, key);
    const receipt = await findReceipt(tx, key);
    if (receipt) {
      if (receipt.inputHash !== hash) {
        return failure("idempotency_mismatch", "This idempotency key was already used with different input.");
      }
      return { ok: true, result: receipt.result as Result, replayed: true };
    }

    const aggregate = await feature.load(tx, command, principal);
    if (aggregate === undefined || !feature.canAccess(principal, aggregate)) {
      return failure("not_found", "Not found.");
    }
    if (meta.expectedRevision !== undefined) {
      if (!feature.revision) return failure("bad_request", "This command does not take a revision.");
      const current = feature.revision(aggregate);
      if (current !== meta.expectedRevision) {
        return failure("conflict", "Someone else changed this first. Reload and try again.", {
          currentRevision: current,
        });
      }
    }

    const now = kernel.now?.() ?? new Date();
    const decision = feature.decide(aggregate, command, { principal, now });
    if (!decision.ok) return failure(decision.code, decision.message, decision.details);

    // Serialize once: the receipt stores exactly what the first caller gets.
    const resultJson = JSON.stringify(decision.result) ?? "null";
    await feature.save(tx, aggregate, decision.change);
    await appendAudit(tx, principal, meta.requestId, decision.audit ?? []);
    await appendActivity(tx, principal, meta.requestId, decision.activity ?? []);
    await storeReceipt(tx, key, {
      kind: feature.kind,
      inputHash: hash,
      resultJson,
      expiresAt: new Date(now.getTime() + RECEIPT_TTL_MS),
    });
    await notifyTopics(tx, decision.topics ?? []);
    return { ok: true, result: JSON.parse(resultJson) as Result, replayed: false };
  });
}
