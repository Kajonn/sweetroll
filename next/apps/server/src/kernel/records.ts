import type { PoolClient } from "pg";
import type { Principal } from "./principal.ts";

// The records every command may leave besides its own change: an audit
// entry, activity for the table, and change notifications. Each kind is
// written with one statement however many entries a command produces.

export type AuditEntry = {
  readonly scopeType: string;
  readonly scopeId: string;
  readonly kind: string;
  readonly details?: Readonly<Record<string, unknown>>;
};

/** Who may see an activity row; the reader query applies it. */
export type Audience =
  | { readonly kind: "gm" }
  | { readonly kind: "players" }
  | { readonly kind: "owner" }
  | { readonly kind: "selected"; readonly userIds: readonly string[] };

export type ActivityEntry = {
  readonly kind: string;
  readonly campaignId?: string;
  readonly characterId?: string;
  /** The character's revision after what happened. */
  readonly characterRevision?: number;
  readonly rollId?: string;
  readonly audience: Audience;
  readonly payload?: Readonly<Record<string, unknown>>;
};

/** The PostgreSQL channel that carries change topics to the event streams. */
export const CHANGE_CHANNEL = "sweetroll_changes";

export async function appendAudit(
  tx: PoolClient,
  principal: Principal,
  requestId: string,
  entries: readonly AuditEntry[],
): Promise<void> {
  if (entries.length === 0) return;
  const rows = entries.map((entry) => ({
    scope_type: entry.scopeType,
    scope_id: entry.scopeId,
    kind: entry.kind,
    details: entry.details ?? {},
  }));
  await tx.query(
    `INSERT INTO audit_log (user_id, via, request_id, scope_type, scope_id, kind, details)
     SELECT $1, $2, $3, r.scope_type, r.scope_id, r.kind, r.details
     FROM jsonb_to_recordset($4::jsonb) AS r(scope_type text, scope_id uuid, kind text, details jsonb)`,
    [principal.userId, principal.via, requestId, JSON.stringify(rows)],
  );
}

export async function appendActivity(
  tx: PoolClient,
  principal: Principal,
  requestId: string,
  entries: readonly ActivityEntry[],
): Promise<void> {
  if (entries.length === 0) return;
  const rows = entries.map((entry) => ({
    kind: entry.kind,
    campaign_id: entry.campaignId ?? null,
    character_id: entry.characterId ?? null,
    character_revision: entry.characterRevision ?? null,
    roll_id: entry.rollId ?? null,
    audience: entry.audience.kind,
    audience_user_ids: entry.audience.kind === "selected" ? entry.audience.userIds : [],
    payload: entry.payload ?? {},
  }));
  await tx.query(
    `INSERT INTO activity
       (actor_id, request_id, kind, campaign_id, character_id, character_revision, roll_id,
        audience, audience_user_ids, payload)
     SELECT $1, $2, r.kind, r.campaign_id, r.character_id, r.character_revision, r.roll_id,
            r.audience, ARRAY(SELECT jsonb_array_elements_text(r.audience_user_ids))::uuid[], r.payload
     FROM jsonb_to_recordset($3::jsonb)
       AS r(kind text, campaign_id uuid, character_id uuid, character_revision integer, roll_id uuid,
            audience text, audience_user_ids jsonb, payload jsonb)`,
    [principal.userId, requestId, JSON.stringify(rows)],
  );
}

/**
 * Queues one notification per distinct topic. PostgreSQL delivers them only
 * when the transaction commits, so a listener never hears of a change it
 * cannot read yet, and a rolled-back command sends nothing.
 */
export async function notifyTopics(tx: PoolClient, topics: readonly string[]): Promise<void> {
  if (topics.length === 0) return;
  await tx.query("SELECT pg_notify($1, topic) FROM unnest($2::text[]) AS topic", [
    CHANGE_CHANNEL,
    [...new Set(topics)],
  ]);
}
