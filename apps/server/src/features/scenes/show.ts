import {
  type CommandMeta,
  type CommandResult,
  type Feature,
  type Kernel,
  reject,
  runCommand,
} from "../../kernel/command.ts";
import type { Principal } from "../../kernel/principal.ts";
import { changedForGms } from "../campaigns/changes.ts";
import { inCampaign, type OnCampaign, refuseClosed, refuseNotGm } from "../campaigns/commands.ts";
import { type OpenCampaign, openCampaign } from "../campaigns/records.ts";
import { openCampaignOf, saveShownScene } from "./records.ts";

// Which scene the displays of a campaign show. All of them show the same one,
// and follow when a GM shows another.

type ShowScene = OnCampaign & { readonly sceneId: string | null };
type WithScene = OpenCampaign & { readonly known: boolean };

const showFeature: Feature<ShowScene, WithScene, string | null, { sceneId: string | null }> = {
  ...inCampaign,
  kind: "scene.show",
  async load(tx, { campaignId, sceneId }, principal) {
    const open = await openCampaign(tx, principal, campaignId, "shared");
    if (open === undefined) return undefined;
    const home = sceneId === null ? open : await openCampaignOf(tx, principal, sceneId);
    return { ...open, known: home?.campaign.campaignId === open.campaign.campaignId };
  },
  decide(open, { sceneId }) {
    const refused = refuseNotGm(open) ?? refuseClosed(open);
    if (refused !== undefined) return refused;
    if (!open.known) return reject("not_found", "Not found.");
    const shown = sceneId?.toLowerCase() ?? null;
    return {
      ok: true,
      change: shown,
      result: { sceneId: shown },
      announce: [changedForGms(open.campaign, "display", open.campaign.campaignId)],
    };
  },
  save: (tx, { campaign }, sceneId) => saveShownScene(tx, campaign.campaignId, sceneId),
};

export const showScene = (
  kernel: Kernel,
  principal: Principal,
  request: ShowScene,
  meta: CommandMeta,
): Promise<CommandResult<{ sceneId: string | null }>> =>
  runCommand(kernel, showFeature, principal, request, meta);
