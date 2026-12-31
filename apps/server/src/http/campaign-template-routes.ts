import { campaignProposalRoutes, campaignTemplateRoutes } from "@sweetroll/contracts";
import {
  changeProposalPicture,
  changeTemplateArt,
  downloadPicture,
  type PictureTarget,
  readPicture,
} from "../features/campaigns/pictures.ts";
import {
  type DecideProposal,
  decideProposal,
  listCampaignProposals,
  readProposal,
  submitProposal,
} from "../features/campaigns/proposals.ts";
import {
  type ChangeTemplate,
  changeTemplate,
  createTemplate,
  listBases,
  listCampaignTemplates,
  previewTemplates,
  readTemplate,
} from "../features/campaigns/templates.ts";
import type { CharacterServices } from "../features/characters/services.ts";
import { type CommandMeta, runCommand } from "../kernel/command.ts";
import type { Principal } from "../kernel/principal.ts";
import type { AssetVariant } from "../platform/asset-files.ts";
import { commandResult, found, splitCommand } from "./commands.ts";
import { encodeCursor, idPage, timePage } from "./cursors.ts";
import type { Mount } from "./router.ts";

const TEMPLATE = "expectedTemplateRevision";
const PROPOSAL = "expectedProposalRevision";

type Call = { principal: Principal; reply: Parameters<typeof commandResult>[0] };

/** What GMs add to a campaign and what players suggest for it. */
export function registerCampaignTemplateRoutes(mount: Mount, services: CharacterServices): void {
  registerTemplateRoutes(mount, services);
  registerProposalRoutes(mount, services);
  registerPictureRoutes(mount, services);
}

function registerTemplateRoutes(mount: Mount, services: CharacterServices): void {
  const { pool } = services;

  mount(campaignTemplateRoutes.listCampaignTemplates, async ({ principal, params, query, reply }) => {
    const { kind, status } = query;
    const wanted = { ...params, kind, status };
    const listed = await listCampaignTemplates(pool, principal, wanted, idPage(query));
    const { items, last } = commandResult(reply, listed);
    return { templates: items, nextCursor: encodeCursor(last) };
  });

  mount(
    campaignTemplateRoutes.createCampaignTemplate,
    async ({ principal, params, body, request, reply }) => {
      const { meta, input } = splitCommand(body, request.id);
      return commandResult(reply, await createTemplate(services, principal, { ...params, ...input }, meta));
    },
  );

  mount(campaignTemplateRoutes.listCampaignTemplateBases, async ({ principal, params, reply }) => ({
    templates: commandResult(reply, await listBases(services, principal, params.campaignId)),
  }));

  mount(campaignTemplateRoutes.previewCampaignTemplates, async ({ principal, params, body, reply }) => {
    const target = { ...params, targetUserId: body.targetUserId };
    const listed = await previewTemplates(pool, principal, target, idPage(body));
    const { items, last } = commandResult(reply, listed);
    return { templates: items, nextCursor: encodeCursor(last) };
  });

  mount(campaignTemplateRoutes.readCampaignTemplate, async ({ principal, params, reply }) =>
    commandResult(reply, await readTemplate(pool, principal, params)),
  );

  const change = async ({ principal, reply }: Call, command: ChangeTemplate, meta: CommandMeta) =>
    commandResult(reply, await changeTemplate(services, principal, command, meta));

  mount(campaignTemplateRoutes.updateCampaignTemplate, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id, TEMPLATE);
    return change(call, { command: "update", ...call.params, ...input }, meta);
  });
  mount(campaignTemplateRoutes.archiveCampaignTemplate, async (call) => {
    const { meta } = splitCommand(call.body, call.request.id, TEMPLATE);
    return change(call, { command: "archive", ...call.params }, meta);
  });
  mount(campaignTemplateRoutes.recoverCampaignTemplate, async (call) => {
    const { meta } = splitCommand(call.body, call.request.id, TEMPLATE);
    return change(call, { command: "recover", ...call.params }, meta);
  });
  mount(campaignTemplateRoutes.shareCampaignTemplate, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id, TEMPLATE);
    return change(call, { command: "share", ...call.params, ...input }, meta);
  });
}

function registerProposalRoutes(mount: Mount, { pool, kernel }: CharacterServices): void {
  mount(campaignProposalRoutes.listItemProposals, async ({ principal, params, query, reply }) => {
    const wanted = { ...params, status: query.status };
    const listed = await listCampaignProposals(pool, principal, wanted, timePage(query));
    const { items, last } = commandResult(reply, listed);
    return { proposals: items, nextCursor: encodeCursor(last) };
  });

  mount(campaignProposalRoutes.submitItemProposal, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    const command = { ...params, ...input };
    return commandResult(reply, await runCommand(kernel, submitProposal(), principal, command, meta));
  });

  mount(campaignProposalRoutes.readItemProposal, async ({ principal, params, reply }) =>
    commandResult(reply, await readProposal(pool, principal, params)),
  );

  const decide = async ({ principal, reply }: Call, command: DecideProposal, meta: CommandMeta) =>
    commandResult(reply, await runCommand(kernel, decideProposal(), principal, command, meta));

  mount(campaignProposalRoutes.approveItemProposal, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id, PROPOSAL);
    return decide(call, { verdict: "approve", ...call.params, ...input }, meta);
  });
  mount(campaignProposalRoutes.rejectItemProposal, async (call) => {
    const { meta, input } = splitCommand(call.body, call.request.id, PROPOSAL);
    return decide(call, { verdict: "reject", ...call.params, ...input }, meta);
  });
}

function registerPictureRoutes(mount: Mount, services: CharacterServices): void {
  mount(campaignTemplateRoutes.readCampaignTemplateImage, async ({ principal, params }) =>
    found(await readPicture(services, principal, params)),
  );
  mount(
    campaignTemplateRoutes.setCampaignTemplateImage,
    async ({ principal, params, body, request, reply }) => {
      const { meta, input: upload } = splitCommand(body, request.id, TEMPLATE);
      return commandResult(reply, await changeTemplateArt(services, principal, params, upload, meta));
    },
  );
  mount(
    campaignTemplateRoutes.removeCampaignTemplateImage,
    async ({ principal, params, body, request, reply }) => {
      const { meta } = splitCommand(body, request.id, TEMPLATE);
      return commandResult(reply, await changeTemplateArt(services, principal, params, null, meta));
    },
  );

  mount(campaignProposalRoutes.readItemProposalImage, async ({ principal, params }) =>
    found(await readPicture(services, principal, params)),
  );
  mount(campaignProposalRoutes.setItemProposalImage, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id, PROPOSAL);
    const { expectedImageRevision, ...upload } = input;
    const target = { ...params, expectedImageRevision };
    return commandResult(reply, await changeProposalPicture(services, principal, target, upload, meta));
  });
  mount(
    campaignProposalRoutes.removeItemProposalImage,
    async ({ principal, params, body, request, reply }) => {
      const { meta, input } = splitCommand(body, request.id, PROPOSAL);
      const target = { ...params, ...input };
      return commandResult(reply, await changeProposalPicture(services, principal, target, null, meta));
    },
  );

  const download =
    (variant: AssetVariant) =>
    async ({ principal, params }: { principal: Principal; params: PictureTarget & { fileId: string } }) => {
      const { fileId, ...target } = params;
      return found(await downloadPicture(services, principal, target, fileId, variant));
    };
  mount(campaignTemplateRoutes.downloadCampaignTemplateImage, download("image"));
  mount(campaignTemplateRoutes.downloadCampaignTemplateImageThumbnail, download("thumbnail"));
  mount(campaignProposalRoutes.downloadItemProposalImage, download("image"));
  mount(campaignProposalRoutes.downloadItemProposalImageThumbnail, download("thumbnail"));
}
