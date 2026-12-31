import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import type { SystemDocumentV1 } from "@sweetroll/rules/schema";
import { api, publish } from "./data.ts";
import { trailDocument } from "./trail.ts";

// A campaign with people in it, made through the API as each of them.

const key = () => ({ idempotencyKey: randomUUID() });

/** What the campaign has now, for a command that names its revision. */
export async function revisionOf(
  page: Page,
  campaignId: string,
): Promise<{ expectedCampaignRevision: number }> {
  const { revision } = await api<{ revision: number }>(page, "GET", `/campaigns/${campaignId}`);
  return { expectedCampaignRevision: revision };
}

/** Starts a campaign as the person of the page, on rules of the tests. */
export async function campaign(
  gm: Page,
  {
    title = "The Ninth Gate",
    document = trailDocument,
  }: { title?: string; document?: SystemDocumentV1 } = {},
): Promise<string> {
  const systemVersionId = await publish(gm, document);
  const { campaignId } = await api<{ campaignId: string }>(gm, "POST", "/campaigns", {
    title,
    systemVersionId,
    ...key(),
  });
  return campaignId;
}

/** Makes an invitation and returns its token. */
export async function invite(
  gm: Page,
  campaignId: string,
  intendedRole: "player" | "co_gm" = "player",
): Promise<string> {
  const { token } = await api<{ token: string }>(gm, "POST", `/campaigns/${campaignId}/invitations`, {
    intendedRole,
    ...(await revisionOf(gm, campaignId)),
    ...key(),
  });
  return token;
}

type Review = { campaignId: string; invitationRevision: number; accessRevision: number };

/** Lets the person of another page into the campaign. Returns who they are. */
export async function join(
  gm: Page,
  person: Page,
  campaignId: string,
  role: "player" | "co_gm" = "player",
): Promise<string> {
  const token = await invite(gm, campaignId, role);
  const review = await api<Review>(person, "POST", "/invitations/review", { token });
  const { membership } = await api<{ membership: { userId: string } }>(
    person,
    "POST",
    "/invitations/accept",
    {
      campaignId,
      token,
      expectedInvitationRevision: review.invitationRevision,
      reviewedAccessRevision: review.accessRevision,
      ...key(),
    },
  );
  return membership.userId;
}

/** Makes a character in the campaign: one's own for a player, one of nobody for a GM. */
export async function characterIn(
  page: Page,
  campaignId: string,
  name: string,
  more: { entityDefinitionId?: string; controllerUserIds?: readonly string[] } = {},
): Promise<string> {
  const { characterId } = await api<{ characterId: string }>(
    page,
    "POST",
    `/campaigns/${campaignId}/characters`,
    {
      name,
      entityDefinitionId: "hero",
      ...more,
      ...(await revisionOf(page, campaignId)),
      ...key(),
    },
  );
  return characterId;
}

/** Writes a note. A GM's is for GMs only unless it says otherwise. */
export async function note(
  page: Page,
  campaignId: string,
  title: string,
  more: { body?: string; audience?: string; grantedUserIds?: readonly string[] } = {},
): Promise<string> {
  const { contentId } = await api<{ contentId: string }>(page, "POST", `/campaigns/${campaignId}/content`, {
    title,
    ...more,
    ...key(),
  });
  return contentId;
}

/** Makes an item that is only in the campaign. All players see it unless it says otherwise. */
export async function campaignItem(
  gm: Page,
  campaignId: string,
  name: string,
  more: { audience?: "gm_only"; kind?: string } = {},
): Promise<string> {
  const { templateId } = await api<{ templateId: string }>(
    gm,
    "POST",
    `/campaigns/${campaignId}/item-templates`,
    { kind: "item", content: { name }, ...more, ...key() },
  );
  return templateId;
}

/** Sends an item to the GMs, as a player. */
export async function propose(player: Page, campaignId: string, name: string): Promise<string> {
  const { proposalId } = await api<{ proposalId: string }>(
    player,
    "POST",
    `/campaigns/${campaignId}/item-proposals`,
    { kind: "item", content: { name }, ...key() },
  );
  return proposalId;
}

/** Lets everyone use the system of a campaign. Returns the version that the campaign has. */
export async function openToAll(gm: Page, campaignId: string): Promise<string> {
  const { systemVersionId } = await api<{ systemVersionId: string }>(gm, "GET", `/campaigns/${campaignId}`);
  const { systemId } = await api<{ systemId: string }>(
    gm,
    "GET",
    `/characters/creation-options?systemVersionId=${systemVersionId}`,
  );
  await api(gm, "PUT", `/systems/${systemId}/sharing`, { access: "public" });
  return systemVersionId;
}
