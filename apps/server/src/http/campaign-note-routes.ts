import { campaignContentRoutes, campaignRecordRoutes } from "@sweetroll/contracts";
import { listCampaignActivity } from "../features/campaigns/activity.ts";
import { enterCampaign } from "../features/campaigns/commands.ts";
import { exportCampaign } from "../features/campaigns/export.ts";
import {
  editNote,
  hideNote,
  listOwnView,
  nameReaders,
  previewNotes,
  readNote,
  recoverNote,
  writeNote,
} from "../features/campaigns/notes.ts";
import type { CharacterServices } from "../features/characters/services.ts";
import { runCommand } from "../kernel/command.ts";
import { commandResult, splitCommand } from "./commands.ts";
import { encodeCursor, timePage } from "./cursors.ts";
import type { Mount } from "./router.ts";

const REVISION = "expectedContentRevision";

/** The notes of a campaign, and what happened in it. */
export function registerCampaignNoteRoutes(mount: Mount, services: CharacterServices): void {
  const { pool, kernel } = services;

  mount(campaignRecordRoutes.listCampaignActivity, async ({ principal, params, query, reply }) => {
    const open = commandResult(reply, await enterCampaign(pool, principal, params.campaignId));
    const { items, last } = await listCampaignActivity(pool, open, principal.userId, timePage(query));
    return { events: items, nextCursor: encodeCursor(last) };
  });

  // An export is a read: the same key again reads what there is then.
  mount(campaignRecordRoutes.exportCampaign, async ({ principal, params, reply }) =>
    commandResult(reply, await exportCampaign(pool, principal, params)),
  );

  mount(campaignContentRoutes.listCampaignContent, async ({ principal, params, query, reply }) => {
    const open = commandResult(reply, await enterCampaign(pool, principal, params.campaignId));
    const { status = "active" } = query;
    const { items, last } = await listOwnView(pool, open, principal, status, timePage(query));
    return { content: items, nextCursor: encodeCursor(last) };
  });

  mount(campaignContentRoutes.createCampaignContent, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    return commandResult(reply, await writeNote(services, principal, { ...params, ...input }, meta));
  });

  mount(campaignContentRoutes.previewCampaignContent, async ({ principal, params, body, reply }) =>
    commandResult(reply, await previewNotes(pool, principal, { ...params, ...body })),
  );

  mount(campaignContentRoutes.readCampaignContent, async ({ principal, params, reply }) =>
    commandResult(reply, await readNote(pool, principal, params.contentId)),
  );

  mount(campaignContentRoutes.updateCampaignContent, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id, REVISION);
    return commandResult(reply, await runCommand(kernel, editNote, principal, { ...params, ...input }, meta));
  });

  mount(campaignContentRoutes.replaceContentGrants, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id, REVISION);
    const command = { ...params, ...input };
    return commandResult(reply, await runCommand(kernel, nameReaders, principal, command, meta));
  });

  mount(campaignContentRoutes.hideCampaignContent, async ({ principal, params, body, request, reply }) => {
    const { meta } = splitCommand(body, request.id, REVISION);
    return commandResult(reply, await runCommand(kernel, hideNote, principal, params, meta));
  });

  mount(campaignContentRoutes.recoverCampaignContent, async ({ principal, params, body, request, reply }) => {
    const { meta } = splitCommand(body, request.id, REVISION);
    return commandResult(reply, await runCommand(kernel, recoverNote, principal, params, meta));
  });
}
