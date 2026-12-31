import type { CampaignCharacterPage } from "@sweetroll/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useCall } from "../../api/client.ts";
import { allPages } from "../../api/pages.ts";
import { useCampaign, useCampaignRead } from "../CampaignContext.ts";
import { campaignKey } from "../data.ts";

export type Listed = CampaignCharacterPage["characters"][number];

const LIST = ["characters", "list"];

function useReadList() {
  const call = useCall();
  const { campaignId } = useCampaign();
  return (signal: AbortSignal) =>
    allPages<Listed>(async (cursor) => {
      const query = { limit: 100, ...(cursor !== undefined && { cursor }) };
      const input = { params: { campaignId }, query };
      const page = await call("GET /campaigns/{campaignId}/characters", input, { signal });
      return { items: page.characters, nextCursor: page.nextCursor };
    });
}

/** Every character of the campaign, also the archived ones; for a player the ones they play. */
export const useCampaignCharacters = () => useCampaignRead(LIST, useReadList());

/** Asks again how a character stands, for a change that came too late. */
export function useFreshCharacter() {
  const client = useQueryClient();
  const read = useReadList();
  const queryKey = campaignKey(useCampaign().campaignId, ...LIST);
  return async (characterId: string): Promise<Listed | undefined> => {
    const all = await client.fetchQuery({ queryKey, queryFn: ({ signal }) => read(signal), staleTime: 0 });
    return all.find((one) => one.characterId === characterId);
  };
}

/** What a character can be here, by the rules of the campaign. */
export function useKinds() {
  const call = useCall();
  const { campaignId } = useCampaign();
  return useCampaignRead(["rules", "kinds"], async (signal) => {
    const input = { params: { campaignId } };
    return (await call("GET /campaigns/{campaignId}/creation-options", input, { signal })).entities;
  });
}
export type Kind = NonNullable<ReturnType<typeof useKinds>["data"]>[number];
