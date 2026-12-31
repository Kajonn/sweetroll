import type { CampaignExport } from "@sweetroll/contracts";
import type { RollResultV1 } from "@sweetroll/rules/documents";
import { formatRollBreakdown } from "@sweetroll/rules/language";
import type pg from "pg";
import { type CommandResult, failure } from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { withReadOnlyTransaction } from "../../platform/transactions.ts";
import { reachOf } from "../../policy/campaigns.ts";
import { tableRollsSeen } from "../characters/roll-records.ts";
import { listCampaignActivity } from "./activity.ts";
import { enterCampaign, type OnCampaign } from "./commands.ts";
import { noteJson, notesSeen, readNotes } from "./note-records.ts";
import { allProposals, proposalJson } from "./proposal-records.ts";
import { campaignJson, type OpenCampaign } from "./records.ts";
import { allTemplates, templateJson } from "./template-records.ts";

// A campaign in one document, for its GMs: what they may see of it at one
// moment. Private notes and rolls of others are not in it.

export type ExportLimits = { readonly records: number; readonly bytes: number };
const LIMITS: ExportLimits = { records: 10_000, bytes: 10 * 1024 * 1024 };

type Shown = ReturnType<typeof shownIn>;
function shownIn({ seat }: OpenCampaign, userId: string) {
  const rolls = tableRollsSeen(seat.role, userId, 2);
  return { rolls, notes: notesSeen(reachOf("note", seat.role), userId, 2 + rolls.params.length) };
}

/** How much there is, before any of it is read. */
async function measure(
  tx: Queryable,
  campaignId: string,
  { rolls, notes }: Shown,
): Promise<{ records: number; bytes: number }> {
  const { rows } = await tx.query<{ records: string; bytes: string }>(
    `SELECT sum(records) AS records, coalesce(sum(bytes), 0) AS bytes FROM (
       SELECT count(*) AS records, sum(octet_length(r.result::text)) AS bytes
         FROM rolls r WHERE r.campaign_id = $1 AND ${rolls.sql}
       UNION ALL
       SELECT count(*), sum(octet_length(n.body))
         FROM campaign_notes n WHERE n.campaign_id = $1 AND n.deleted_at IS NULL AND ${notes.sql}
       UNION ALL SELECT count(*), 0 FROM campaign_members WHERE campaign_id = $1
       UNION ALL SELECT count(*), sum(octet_length(content::text)) FROM campaign_templates WHERE campaign_id = $1
       UNION ALL SELECT count(*), sum(octet_length(content::text)) FROM campaign_proposals WHERE campaign_id = $1
     ) parts`,
    [campaignId, ...rolls.params, ...notes.params],
  );
  return { records: Number(rows[0]?.records), bytes: Number(rows[0]?.bytes) };
}

type RollRow = { id: string; character_id: string; actor_id: string; result: RollResultV1; created_at: Date };

async function readRolls(
  tx: Queryable,
  campaignId: string,
  { rolls }: Shown,
): Promise<CampaignExport["rolls"]> {
  const { rows } = await tx.query<RollRow>(
    `SELECT r.id, r.character_id, r.actor_id, r.result, r.created_at
     FROM rolls r WHERE r.campaign_id = $1 AND ${rolls.sql} ORDER BY r.created_at, r.id`,
    [campaignId, ...rolls.params],
  );
  return rows.map((row) => {
    const { schemaVersion: _version, ...result } = row.result;
    return {
      ...result,
      rollId: row.id,
      characterId: row.character_id,
      actorId: row.actor_id,
      breakdownText: formatRollBreakdown(result.breakdown, result.dice),
      occurredAt: row.created_at.toISOString(),
    };
  });
}

async function readMembers(tx: Queryable, campaignId: string): Promise<CampaignExport["members"]> {
  const { rows } = await tx.query<{ userId: string }>(
    `SELECT user_id AS "userId", role, status, generation FROM campaign_members
     WHERE campaign_id = $1 ORDER BY user_id`,
    [campaignId],
  );
  return rows;
}

export function exportCampaign(
  pool: pg.Pool,
  principal: Principal,
  { campaignId: wanted }: OnCampaign,
  limits = LIMITS,
): Promise<CommandResult<CampaignExport>> {
  const { userId } = principal;
  return withReadOnlyTransaction(
    pool,
    async (tx) => {
      const entered = await enterCampaign(tx, principal, wanted, "gm");
      if (!entered.ok) return entered;
      const open = entered.result;
      const { campaign, seat } = open;
      const { campaignId } = campaign;
      const shown = shownIn(open, userId);
      const { records, bytes } = await measure(tx, campaignId, shown);
      const left = limits.records - records;
      const activity =
        left < 0 ? null : await listCampaignActivity(tx, open, userId, { limit: left + 1, after: undefined });
      if (activity === null || activity.items.length > left || bytes > limits.bytes) {
        return failure(
          "too_large",
          `The campaign has more than an export holds: ${limits.records} records or ${limits.bytes / 1024 / 1024} MiB.`,
        );
      }
      const reader = { userId, role: seat.role };
      const notes = await readNotes(tx, campaignId, { reach: reachOf("note", seat.role), userId });
      const result: CampaignExport = {
        exportVersion: 1,
        campaign: campaignJson(campaign),
        members: await readMembers(tx, campaignId),
        content: notes.map((note) => {
          const {
            grantedUserIds,
            status: _status,
            deletedAt: _deletedAt,
            ...content
          } = noteJson(note, reader);
          return note.audience === "selected_players" ? { ...content, grantedUserIds } : content;
        }),
        activity: activity.items
          .reverse()
          .map(({ roll: _roll, action: _action, character: _character, ...event }) => event),
        rolls: await readRolls(tx, campaignId, shown),
        templates: (await allTemplates(tx, campaignId)).map((template) => templateJson(template)),
        proposals: (await allProposals(tx, campaignId)).map(proposalJson),
      };
      return { ok: true, replayed: false, result };
    },
    { isolation: "repeatable read" },
  );
}
