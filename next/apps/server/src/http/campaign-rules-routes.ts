import { campaignCompositionRoutes, campaignImageRoutes } from "@sweetroll/contracts";
import { checkCampaignMove, moveCampaign, readCampaignOptions } from "../features/campaigns/composition.ts";
import {
  addCampaignImage,
  downloadCampaignImage,
  listCampaignImages,
  removeCampaignImage,
} from "../features/campaigns/scene-images.ts";
import type { CharacterServices } from "../features/characters/services.ts";
import type { Principal } from "../kernel/principal.ts";
import type { AssetVariant } from "../platform/asset-files.ts";
import { commandResult, splitCommand } from "./commands.ts";
import { idPage } from "./cursors.ts";
import type { Mount } from "./router.ts";

/** The rules of a campaign and the pictures for its scenes, both for its GMs. */
export function registerCampaignRulesRoutes(mount: Mount, services: CharacterServices): void {
  mount(campaignCompositionRoutes.readCampaignCompositionOptions, async ({ principal, params, reply }) =>
    commandResult(reply, await readCampaignOptions(services, principal, params.campaignId)),
  );
  mount(campaignCompositionRoutes.checkCampaignComposition, async ({ principal, params, body, reply }) =>
    commandResult(reply, await checkCampaignMove(services, principal, params, body.target)),
  );
  mount(
    campaignCompositionRoutes.changeCampaignComposition,
    async ({ principal, params, body, request, reply }) => {
      const { meta, input } = splitCommand(body, request.id, "expectedCampaignRevision");
      return commandResult(reply, await moveCampaign(services, principal, { ...params, ...input }, meta));
    },
  );
  registerImageRoutes(mount, services);
}

function registerImageRoutes(mount: Mount, services: CharacterServices): void {
  mount(campaignImageRoutes.listCampaignImages, async ({ principal, params, query, reply }) => {
    // The cursor of this list is the ID of its last image.
    const { limit, cursor } = query;
    const page = {
      ...idPage(limit === undefined ? {} : { limit }),
      after: cursor === undefined ? undefined : [cursor],
    };
    const listed = await listCampaignImages(services.pool, principal, params, page);
    const { items, last } = commandResult(reply, listed);
    return { images: items, nextCursor: last?.[0] ?? null };
  });
  mount(campaignImageRoutes.uploadCampaignImage, async ({ principal, params, body, request, reply }) => {
    const { meta, input } = splitCommand(body, request.id);
    const { name, ...upload } = input;
    return commandResult(
      reply,
      await addCampaignImage(services, principal, { ...params, name }, upload, meta),
    );
  });
  mount(campaignImageRoutes.deleteCampaignImage, async ({ principal, params, body, request, reply }) => {
    const { meta } = splitCommand(body, request.id);
    return commandResult(reply, await removeCampaignImage(services, principal, params, meta));
  });

  type Call = {
    principal: Principal;
    params: { campaignId: string; fileId: string };
    reply: Parameters<typeof commandResult>[0];
  };
  const download =
    (variant: AssetVariant) =>
    async ({ principal, params, reply }: Call) =>
      commandResult(reply, await downloadCampaignImage(services, principal, params, variant));
  mount(campaignImageRoutes.downloadCampaignImage, download("image"));
  mount(campaignImageRoutes.downloadCampaignImageThumbnail, download("thumbnail"));
}
