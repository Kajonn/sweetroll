import type { TableThrows } from "@sweetroll/contracts";
import type { CommandResult } from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import type { Queryable } from "../../platform/database.ts";
import { reachOf } from "../../policy/campaigns.ts";
import { inReach } from "../../policy/reach-sql.ts";
import { enterCampaign, type OnCampaign } from "./commands.ts";

type Thrown = TableThrows["throws"][number];
type ThrowRow = {
  id: string;
  actor_id: string;
  character_id: string;
  audience: Thrown["audience"];
  color: string;
  dice: Thrown["dice"];
  launch: Thrown["launch"];
  settled: Omit<NonNullable<Thrown["settled"]>, "rollId"> | null;
  expires_at: Date;
};

/** More than a table throws in a minute. */
const MAX_THROWS = 64;

/** The throws of the last minute that a member may see, the latest first. */
export async function listTableThrows(
  tx: Queryable,
  principal: Principal,
  { campaignId }: OnCampaign,
): Promise<CommandResult<TableThrows>> {
  const entered = await enterCampaign(tx, principal, campaignId);
  if (!entered.ok) return entered;
  const { seat, campaign } = entered.result;
  const source = { audience: "t.audience", own: "t.private_to" };
  const seen = inReach(reachOf("roll", seat.role), principal.userId, source, 4);
  const now = new Date();
  const { rows } = await tx.query<ThrowRow>(
    `SELECT t.id, t.actor_id, t.character_id, t.audience, t.color, t.dice, t.launch, t.settled, t.expires_at
     FROM throws t WHERE t.campaign_id = $1 AND t.expires_at > $2 AND ${seen.sql}
     ORDER BY t.expires_at DESC, t.id DESC LIMIT $3`,
    [campaign.campaignId, now, MAX_THROWS, ...seen.params],
  );
  const throws = rows.map((row) => ({
    attemptId: row.id,
    actorId: row.actor_id,
    characterId: row.character_id,
    audience: row.audience,
    color: row.color,
    dice: row.dice,
    launch: row.launch,
    expiresAt: row.expires_at.toISOString(),
    // The throw became the roll with its ID.
    settled: row.settled && { ...row.settled, rollId: row.id },
  }));
  return { ok: true, replayed: false, result: { throws, serverTime: now.toISOString() } };
}
