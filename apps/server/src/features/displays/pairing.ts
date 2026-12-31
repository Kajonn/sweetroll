import { randomInt, randomUUID } from "node:crypto";
import type { DisplayList } from "@sweetroll/contracts";
import { hashSecret, newSecret } from "../../identity/secrets.ts";
import { announce } from "../../kernel/changes.ts";
import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  type Kernel,
  reject,
  runCommand,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { type TransactionPool, withTransaction } from "../../platform/transactions.ts";
import { changedForGms } from "../campaigns/changes.ts";
import {
  campaignTrace,
  enterCampaign,
  inCampaign,
  type OnCampaign,
  refuseClosed,
  refuseNotGm,
} from "../campaigns/commands.ts";
import { type OpenCampaign, openCampaign } from "../campaigns/records.ts";
import { notFound } from "../systems/services.ts";

// Pairing a display with a campaign. A GM makes a code, someone types it on
// the display, and the display gets a secret of its own.

const CODE_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const CODE_LENGTH = 8;
const MAX_LIVE_CODES = 5;
const MAX_DISPLAYS = 50;

const newCode = (): string =>
  Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");

type MakeCode = OnCampaign & { readonly code: string };
type WithCounts = OpenCampaign & { readonly codes: number; readonly displays: number };

// Without a receipt: the code would be readable in it.
const codeFeature: Feature<MakeCode, WithCounts, MakeCode, { code: string }> = {
  ...inCampaign,
  kind: "display.code",
  idempotency: "optional",
  async load(tx, { campaignId }, principal) {
    const open = await openCampaign(tx, principal, campaignId, "alone");
    if (open === undefined) return undefined;
    const { rows } = await tx.query<{ codes: number; displays: number }>(
      `SELECT (SELECT count(*) FROM display_codes WHERE campaign_id = $1 AND expires_at > now())::integer AS codes,
              (SELECT count(*) FROM displays WHERE campaign_id = $1 AND revoked_at IS NULL)::integer AS displays`,
      [campaignId],
    );
    return { ...open, codes: rows[0]?.codes ?? 0, displays: rows[0]?.displays ?? 0 };
  },
  decide(open, { campaignId, code }) {
    const refused = refuseNotGm(open) ?? refuseClosed(open);
    if (refused !== undefined) return refused;
    if (open.codes >= MAX_LIVE_CODES) {
      return reject("conflict", "Use one of the codes you made, or wait until one runs out.");
    }
    if (open.displays >= MAX_DISPLAYS) {
      return reject("conflict", `The campaign has ${MAX_DISPLAYS} displays. Revoke one first.`);
    }
    return {
      ok: true,
      change: { campaignId, code },
      result: { code },
      ...campaignTrace(open.campaign.campaignId, "display_code_created"),
    };
  },
  async save(tx, _open, { campaignId, code }) {
    const { rowCount } = await tx.query(
      `INSERT INTO display_codes (code_hash, campaign_id, expires_at)
       VALUES ($1, $2, now() + interval '5 minutes') ON CONFLICT DO NOTHING`,
      [hashSecret(code), campaignId],
    );
    return rowCount === 1 ? undefined : reject("conflict", "The code could not be made. Try again.");
  },
};

export const createDisplayCode = (
  kernel: Kernel,
  principal: Principal,
  { campaignId }: OnCampaign,
  meta: CommandMeta,
): Promise<CommandResult<{ code: string }>> =>
  runCommand(kernel, codeFeature, principal, { campaignId, code: newCode() }, meta);

type DisplayRow = { id: string; campaign_id: string; revoked_at: Date | null; created_at: Date };

export async function listDisplays(
  tx: Queryable,
  principal: Principal,
  { campaignId }: OnCampaign,
): Promise<CommandResult<DisplayList>> {
  const entered = await enterCampaign(tx, principal, campaignId, "gm");
  if (!entered.ok) return entered;
  const { rows } = await tx.query<DisplayRow>(
    `SELECT id, campaign_id, revoked_at, created_at FROM displays
     WHERE campaign_id = $1 ORDER BY created_at DESC, id DESC`,
    [campaignId],
  );
  const displays = rows.map((row) => ({
    displayId: row.id,
    campaignId: row.campaign_id,
    revokedAt: row.revoked_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
  }));
  return { ok: true, replayed: false, result: { displays } };
}

type OnDisplay = OnCampaign & { readonly displayId: string };
type WithDisplay = OpenCampaign & { readonly displayId: string };

// Also in an archived campaign: taking access away is always possible.
const revokeFeature: Feature<OnDisplay, WithDisplay, string, { displayId: string }> = {
  ...inCampaign,
  kind: "display.revoke",
  idempotency: "optional",
  async load(tx, { campaignId, displayId }, principal) {
    const open = await openCampaign(tx, principal, campaignId, "shared");
    if (open === undefined) return undefined;
    // A player is told that only GMs do this, whether there is such a display or not.
    if (refuseNotGm(open) !== undefined) return { ...open, displayId };
    const { rows } = await tx.query<{ id: string }>(
      "SELECT id FROM displays WHERE id = $1 AND campaign_id = $2 AND revoked_at IS NULL FOR UPDATE",
      [displayId, campaignId],
    );
    return rows[0] && { ...open, displayId: rows[0].id };
  },
  decide(open) {
    const refused = refuseNotGm(open);
    if (refused !== undefined) return refused;
    const { campaign, displayId } = open;
    return {
      ok: true,
      change: displayId,
      result: { displayId },
      ...campaignTrace(campaign.campaignId, "display_revoked", { displayId }),
      announce: [changedForGms(campaign, "display", displayId)],
    };
  },
  async save(tx, _open, displayId) {
    await tx.query("UPDATE displays SET revoked_at = now() WHERE id = $1", [displayId]);
  },
};

export const revokeDisplay = (
  kernel: Kernel,
  principal: Principal,
  request: OnDisplay,
  meta: CommandMeta,
): Promise<CommandResult<{ displayId: string }>> =>
  runCommand(kernel, revokeFeature, principal, request, meta);

/**
 * Turns a code into a display. Whoever types it has no account, so this is no
 * command of a person. A code that is wrong, used or too old is not there.
 */
export async function redeemDisplayCode(
  pool: TransactionPool,
  code: string,
): Promise<CommandResult<{ displayId: string; secret: string }>> {
  const displayId = randomUUID();
  const secret = newSecret();
  const paired = await withTransaction(pool, async (tx) => {
    const { rows } = await tx.query<{ campaign_id: string }>(
      `DELETE FROM display_codes d USING campaigns c
       WHERE d.code_hash = $1 AND d.expires_at > now() AND c.id = d.campaign_id AND c.status = 'active'
       RETURNING d.campaign_id`,
      [hashSecret(code)],
    );
    const campaignId = rows[0]?.campaign_id;
    if (campaignId === undefined) return false;
    await tx.query(
      "INSERT INTO displays (id, campaign_id, secret_hash, created_at) VALUES ($1, $2, $3, now())",
      [displayId, campaignId, hashSecret(secret)],
    );
    await announce(tx, [changedForGms({ campaignId }, "display", displayId)]);
    return true;
  });
  return paired ? { ok: true, replayed: false, result: { displayId, secret } } : notFound;
}
