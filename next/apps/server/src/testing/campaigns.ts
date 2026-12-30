import { randomUUID } from "node:crypto";
import type { Campaign, InvitationReview } from "@sweetroll/contracts";
import type { Queryable } from "../platform/database.ts";
import { key, type TestClient } from "./api.ts";
import type { Failure } from "./characters.ts";

// Campaigns for tests: as rows, or opened and joined through the API.

export async function insertCampaign(
  db: Queryable,
  campaign: { readonly ownerId: string; readonly versionId: string; readonly campaignId?: string },
): Promise<string> {
  const { ownerId, versionId, campaignId = randomUUID() } = campaign;
  await db.query(
    `INSERT INTO campaigns (id, title, description, system_version_id, extensions, status, revision,
                            access_revision, created_at, updated_at)
     VALUES ($1, 'River Keep', '', $2, '[]', 'active', 1, 1, now(), now())`,
    [campaignId, versionId],
  );
  await insertMember(db, { campaignId, userId: ownerId, role: "owner" });
  return campaignId;
}

export async function insertMember(
  db: Queryable,
  member: { readonly campaignId: string; readonly userId: string; readonly role: string; status?: string },
): Promise<void> {
  await db.query(
    `INSERT INTO campaign_members (campaign_id, user_id, role, status, generation, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 1, now(), now())`,
    [member.campaignId, member.userId, member.role, member.status ?? "active"],
  );
}

export type TestTable = {
  readonly campaignId: string;
  readonly path: string;
  /** The answer of a read below the campaign's path, which has to succeed. */
  get<T>(path?: string, client?: TestClient): Promise<T>;
  /** Sends a command at the campaign's revision as it is now, unless `body` names one. */
  send<T = Record<string, unknown>>(
    method: string,
    path: string,
    body?: object,
    client?: TestClient,
  ): Promise<{ status: number; body: T & Failure }>;
  /** Invites someone, who accepts. */
  join(client: TestClient, role?: "player" | "co_gm"): Promise<void>;
  remove(client: TestClient): Promise<void>;
};

/** A campaign that `gm` opens through the API. */
export async function openTestTable(
  gm: TestClient,
  systemVersionId: string,
  title = "River Keep",
): Promise<TestTable> {
  const created = await gm.call<Campaign>("POST", "/campaigns", { systemVersionId, title, ...key() });
  if (created.status !== 201) throw new Error(`create failed: ${JSON.stringify(created.body)}`);
  const { campaignId } = created.body;
  const path = `/campaigns/${campaignId}`;
  async function expectOk<T>(answer: Promise<{ status: number; body: T }>): Promise<T> {
    const { status, body } = await answer;
    if (status >= 300) throw new Error(`answered ${status}: ${JSON.stringify(body)}`);
    return body;
  }
  const get = <T>(below = "", client = gm) => expectOk(client.call<T>("GET", path + below));
  const send: TestTable["send"] = async (method, below, body = {}, client = gm) => {
    const named = "expectedCampaignRevision" in body;
    return client.call(method, path + below, {
      ...(!named && { expectedCampaignRevision: (await get<Campaign>()).revision }),
      ...key(),
      ...body,
    });
  };
  return {
    campaignId,
    path,
    get,
    send,
    async join(client, intendedRole = "player") {
      const { token } = await expectOk(send<{ token: string }>("POST", "/invitations", { intendedRole }));
      const { invitationRevision, accessRevision } = await expectOk(
        client.call<InvitationReview>("POST", "/invitations/review", { token }),
      );
      await expectOk(
        client.call("POST", "/invitations/accept", {
          campaignId,
          token,
          expectedInvitationRevision: invitationRevision,
          reviewedAccessRevision: accessRevision,
          ...key(),
        }),
      );
    },
    async remove({ userId }) {
      await expectOk(send("DELETE", `/members/${userId}`));
    },
  };
}
