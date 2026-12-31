import type { Revision } from "./publish.ts";
import type { ScenarioActor } from "./runner.ts";

export const tableScopes = [
  "characters:read",
  "characters:write",
  "campaigns:read",
  "campaigns:write",
] as const;

export type Campaign = Revision & {
  campaignId: string;
  ownerId: string;
  systemVersionId: string;
  title: string;
  description: string;
  status: string;
  accessRevision: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};
export type Member = {
  userId: string;
  role: string;
  status: string;
  generation: number;
  displayName?: string | null;
};
export type Sheet = Revision & {
  characterId: string;
  name: string;
  lifecycle: string;
  ownerId: string | null;
  campaign: {
    campaignId: string;
    controllers: string[];
    placementGeneration: number;
    returnOwnerId: string | null;
  } | null;
  values: Record<string, unknown>;
  entries: Array<{
    entryId: string;
    templateId: string | null;
    quantity?: number;
    values: Record<string, unknown>;
    source?: Record<string, unknown>;
  }>;
};
type Issued = {
  invitationId: string;
  token?: string;
  tokenUnavailable?: true;
  invitationRevision: number;
  status: string;
};
type Review = {
  invitationId: string;
  invitationRevision: number;
  accessRevision: number;
  campaignTitle: string;
  inviterDisplayName: string;
  intendedRole: string;
  systemVersionId: string;
};

/** A campaign of `gm`, with what a table does to it. */
export async function openTable(gm: ScenarioActor, systemVersionId: string, title: string) {
  const { campaignId } = await gm.command<Campaign>("POST /campaigns", { title, systemVersionId }, 201);
  const path = `/campaigns/${campaignId}` as const;
  const read = () => gm.json<Campaign>(`GET ${path}`);
  /** What every command on the campaign itself sends. */
  const now = async () => ({ expectedCampaignRevision: (await read()).revision });
  const invite = async (intendedRole: "player" | "co_gm" = "player") =>
    gm.command<Issued & { token: string }>(
      `POST ${path}/invitations`,
      { intendedRole, ...(await now()) },
      201,
    );
  const review = (who: ScenarioActor, token: string) =>
    who.json<Review>("POST /invitations/review", { token });
  const answer = async (who: ScenarioActor, token: string) => {
    const { invitationRevision, accessRevision } = await review(who, token);
    return {
      campaignId,
      token,
      expectedInvitationRevision: invitationRevision,
      reviewedAccessRevision: accessRevision,
    };
  };
  return {
    campaignId,
    path,
    read,
    now,
    invite,
    review,
    answer,
    async join(who: ScenarioActor, role: "player" | "co_gm" = "player") {
      const { token } = await invite(role);
      return who.command<{ membership: Member; membershipGeneration: number }>(
        "POST /invitations/accept",
        await answer(who, token),
      );
    },
    async remove(by: ScenarioActor, userId: string) {
      return by.command<Member>(`DELETE ${path}/members/${userId}`, await now());
    },
    async create(name: string, controllerUserIds: string[] = [], entityDefinitionId = "character") {
      return gm.command<Sheet>(
        `POST ${path}/characters`,
        { name, entityDefinitionId, controllerUserIds, ...(await now()) },
        201,
      );
    },
  };
}
export type Table = Awaited<ReturnType<typeof openTable>>;
