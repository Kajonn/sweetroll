import { campaignCharacterRoutes, campaignRoutes, campaignScreenRoutes } from "@sweetroll/contracts";
import {
  createCampaignCharacter,
  listCampaignCharacters,
  listClaimableCharacters,
} from "../features/campaigns/characters.ts";
import { enterCampaign } from "../features/campaigns/commands.ts";
import {
  acceptInvitation,
  type ChangeInvitation,
  changeInvitation,
  declineInvitation,
  listInvitations,
  reviewInvitation,
} from "../features/campaigns/invitations.ts";
import {
  type ChangeCampaign,
  changeCampaign,
  createCampaign,
  readCampaign,
} from "../features/campaigns/lifecycle.ts";
import { changeRole, removeMember } from "../features/campaigns/members.ts";
import { adoptCharacter, assignCharacter, claimCharacter } from "../features/campaigns/placement.ts";
import { listCampaigns, listMembers } from "../features/campaigns/records.ts";
import { readCreationOptions, readOverview, readSession } from "../features/campaigns/screens.ts";
import type { CharacterServices } from "../features/characters/services.ts";
import { type CommandMeta, runCommand } from "../kernel/command.ts";
import type { Principal } from "../kernel/principal.ts";
import { commandResult, splitCommand } from "./commands.ts";
import { encodeCursor, timePage } from "./cursors.ts";
import type { Mount } from "./router.ts";

const REVISION = "expectedCampaignRevision";

type Call = { principal: Principal; reply: Parameters<typeof commandResult>[0] };

export function registerCampaignRoutes(mount: Mount, services: CharacterServices): void {
  registerLifecycleRoutes(mount, services);
  registerMemberRoutes(mount, services);
  registerInvitationRoutes(mount, services);
  registerCharacterRoutes(mount, services);
}

function registerLifecycleRoutes(mount: Mount, services: CharacterServices): void {
  const { pool, kernel } = services;

  mount(campaignRoutes.listCampaigns, async ({ principal, query }) => {
    const { items, last } = await listCampaigns(pool, principal.userId, timePage(query));
    return { campaigns: items, nextCursor: encodeCursor(last) };
  });

  mount(campaignRoutes.createCampaign, async ({ principal, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    return commandResult(reply, await createCampaign(services, principal, input, meta));
  });

  mount(campaignRoutes.readCampaign, async ({ principal, params, reply }) =>
    commandResult(reply, await readCampaign(services, principal, params.campaignId)),
  );

  mount(campaignScreenRoutes.readCampaignOverview, async ({ principal, params, reply }) =>
    commandResult(reply, await readOverview(services, principal, params.campaignId)),
  );

  mount(campaignScreenRoutes.readCampaignCreationOptions, async ({ principal, params, reply }) =>
    commandResult(reply, await readCreationOptions(services, principal, params.campaignId)),
  );

  mount(campaignScreenRoutes.readCampaignSession, async ({ principal, params, query, reply }) => {
    const read = await readSession(services, principal, params.campaignId, timePage(query));
    const { session, last } = commandResult(reply, read);
    return { ...session, nextCursor: encodeCursor(last) };
  });

  const change = async ({ principal, reply }: Call, command: ChangeCampaign, meta: CommandMeta) =>
    commandResult(reply, await runCommand(kernel, changeCampaign, principal, command, meta));

  mount(campaignRoutes.updateCampaign, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id, REVISION);
    return change(call, { command: "update", ...call.params, ...input }, meta);
  });
  mount(campaignRoutes.archiveCampaign, async (call) => {
    const { meta } = splitCommand(call.body, call.request.id, REVISION);
    return change(call, { command: "archive", ...call.params }, meta);
  });
  mount(campaignRoutes.recoverCampaign, async (call) => {
    const { meta } = splitCommand(call.body, call.request.id, REVISION);
    return change(call, { command: "recover", ...call.params }, meta);
  });
}

function registerMemberRoutes(mount: Mount, { pool, kernel }: CharacterServices): void {
  mount(campaignRoutes.listCampaignMembers, async ({ principal, params, query, reply }) => {
    const { campaign } = commandResult(reply, await enterCampaign(pool, principal, params.campaignId));
    const { items, last } = await listMembers(pool, campaign.campaignId, timePage(query));
    return { members: items, nextCursor: encodeCursor(last) };
  });

  mount(campaignRoutes.changeMemberRole, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id, REVISION);
    const command = { ...params, ...input };
    return commandResult(reply, await runCommand(kernel, changeRole, principal, command, meta));
  });

  mount(campaignRoutes.removeMember, async ({ principal, params, body, request, reply }) => {
    const { meta } = splitCommand(body, request.id, REVISION);
    return commandResult(reply, await runCommand(kernel, removeMember, principal, params, meta));
  });
}

function registerInvitationRoutes(mount: Mount, services: CharacterServices): void {
  mount(campaignRoutes.listInvitations, async ({ principal, params, query, reply }) => {
    const entered = await enterCampaign(services.pool, principal, params.campaignId, "gm");
    const { campaignId } = commandResult(reply, entered).campaign;
    const { items, last } = await listInvitations(services.pool, campaignId, timePage(query));
    return { invitations: items, nextCursor: encodeCursor(last) };
  });

  const change = async ({ principal, reply }: Call, command: ChangeInvitation, meta: CommandMeta) =>
    commandResult(reply, await changeInvitation(services, principal, command, meta));

  mount(campaignRoutes.issueInvitation, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id, REVISION);
    return change(call, { command: "issue", ...call.params, ...input }, meta);
  });
  mount(campaignRoutes.rotateInvitation, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id, REVISION);
    return change(call, { command: "rotate", ...call.params, ...input }, meta);
  });
  mount(campaignRoutes.revokeInvitation, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id, REVISION);
    return change(call, { command: "revoke", ...call.params, ...input }, meta);
  });

  mount(campaignRoutes.reviewInvitation, async ({ body, reply }) =>
    commandResult(reply, await reviewInvitation(services, body.token)),
  );
  mount(campaignRoutes.acceptInvitation, async ({ principal, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    return commandResult(reply, await acceptInvitation(services, principal, input, meta));
  });
  mount(campaignRoutes.declineInvitation, async ({ principal, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    return commandResult(reply, await declineInvitation(services, principal, input, meta));
  });
}

function registerCharacterRoutes(mount: Mount, services: CharacterServices): void {
  const { pool } = services;

  mount(campaignCharacterRoutes.listCampaignCharacters, async ({ principal, params, query, reply }) => {
    const open = commandResult(reply, await enterCampaign(pool, principal, params.campaignId));
    const { items, last } = await listCampaignCharacters(pool, open, principal.userId, timePage(query));
    return { characters: items, nextCursor: encodeCursor(last) };
  });

  mount(campaignCharacterRoutes.listClaimableCharacters, async ({ principal, params, query, reply }) => {
    const { campaign } = commandResult(reply, await enterCampaign(pool, principal, params.campaignId));
    const page = timePage(query);
    const { items, last } = await listClaimableCharacters(pool, campaign.campaignId, principal.userId, page);
    return { characters: items, nextCursor: encodeCursor(last) };
  });

  mount(
    campaignCharacterRoutes.createCampaignCharacter,
    async ({ principal, params, body, request, reply }) => {
      const { meta, input } = splitCommand(body, request.id, REVISION);
      const command = { ...params, ...input };
      return commandResult(reply, await createCampaignCharacter(services, principal, command, meta));
    },
  );

  mount(
    campaignCharacterRoutes.assignCampaignCharacter,
    async ({ principal, params, body, request, reply }) => {
      const { meta, input } = splitCommand(body, request.id, REVISION);
      return commandResult(reply, await assignCharacter(services, principal, { ...params, ...input }, meta));
    },
  );

  mount(
    campaignCharacterRoutes.claimCampaignCharacter,
    async ({ principal, params, body, request, reply }) => {
      const { meta, input } = splitCommand(body, request.id, REVISION);
      return commandResult(reply, await claimCharacter(services, principal, { ...params, ...input }, meta));
    },
  );

  mount(
    campaignCharacterRoutes.adoptCampaignCharacter,
    async ({ principal, params, body, request, reply }) => {
      const { meta, input } = splitCommand(body, request.id, REVISION);
      return commandResult(reply, await adoptCharacter(services, principal, { ...params, ...input }, meta));
    },
  );
}
