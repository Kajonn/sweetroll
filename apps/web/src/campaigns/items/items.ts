import type { CampaignTemplate, Lifecycle, Proposal } from "@sweetroll/contracts";
import { address } from "../../api/call.ts";
import { useCall } from "../../api/client.ts";
import { allPages } from "../../api/pages.ts";
import { texts } from "../../i18n/texts.ts";
import { useCampaign, useCampaignRead } from "../CampaignContext.ts";
import { campaignKey } from "../data.ts";

const t = texts("campaignItemKinds", {
  item: "Item",
  spell: "Spell",
  talent: "Ability",
  effect: "Effect",
});

export const KINDS = ["item", "spell", "talent", "effect"] as const;
/** What one of a kind is called. */
export const kindName = (kind: (typeof KINDS)[number]): string => t(kind);

/** The queries that show something else after a change of an item or a proposal. */
export function useTouched(...areas: readonly string[]) {
  const { campaignId } = useCampaign();
  return areas.map((area) => campaignKey(campaignId, area));
}

/** The items of the campaign that the person may see. */
export function useItems(status: Lifecycle) {
  const call = useCall();
  const { campaignId } = useCampaign();
  return useCampaignRead(["items", "list", status], (signal) =>
    allPages<CampaignTemplate>(async (cursor) => {
      const query = { status, limit: 100, ...(cursor !== undefined && { cursor }) };
      const input = { params: { campaignId }, query };
      const page = await call("GET /campaigns/{campaignId}/item-templates", input, { signal });
      return { items: page.templates, nextCursor: page.nextCursor };
    }),
  );
}

/** What the rules have that a campaign item can work like. For GMs. */
export function useBases() {
  const call = useCall();
  const { campaignId } = useCampaign();
  return useCampaignRead(["rules", "bases"], async (signal) => {
    const input = { params: { campaignId } };
    return (await call("GET /campaigns/{campaignId}/item-templates/bases", input, { signal })).templates;
  });
}

/** The proposals: all of them for GMs, their own for a player. */
export function useProposals() {
  const call = useCall();
  const { campaignId } = useCampaign();
  return useCampaignRead(["proposals", "list"], (signal) =>
    allPages<Proposal>(async (cursor) => {
      const query = { limit: 100, ...(cursor !== undefined && { cursor }) };
      const input = { params: { campaignId }, query };
      const page = await call("GET /campaigns/{campaignId}/item-proposals", input, { signal });
      return { items: page.proposals, nextCursor: page.nextCursor };
    }),
  );
}

/** Where the picture of an item or a proposal is. The browser asks for it each time, since who may see it can change. */
export function pictureOf(of: CampaignTemplate | Proposal, size: "whole" | "small"): string | undefined {
  if (!of.image) return undefined;
  const { campaignId, image } = of;
  const end = size === "small" ? "/thumbnail" : "";
  return "templateId" in of
    ? address(`/campaigns/{campaignId}/item-templates/{templateId}/image/{fileId}${end}`, {
        campaignId,
        templateId: of.templateId,
        fileId: image.fileId,
      })
    : address(`/campaigns/{campaignId}/item-proposals/{proposalId}/image/{fileId}${end}`, {
        campaignId,
        proposalId: of.proposalId,
        fileId: image.fileId,
      });
}
