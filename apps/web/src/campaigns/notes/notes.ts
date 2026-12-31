import type { Content, ContentSummary } from "@sweetroll/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useChange } from "../../api/change.ts";
import { useCall } from "../../api/client.ts";
import { texts } from "../../i18n/texts.ts";
import { useCampaign, useCampaignRead } from "../CampaignContext.ts";
import { campaignKey } from "../data.ts";

const t = texts("noteAudience", {
  gm_only: "GM only",
  all_players: "All players",
  selected_players: "Selected players",
  owner_only: "Only you",
});

export type NoteAudience = ContentSummary["audience"];
export const NOTE_AUDIENCES: readonly NoteAudience[] = [
  "gm_only",
  "all_players",
  "selected_players",
  "owner_only",
];
export const noteAudienceName = (audience: NoteAudience): string => t(audience);

/** Whether someone reads it who does not run the campaign. */
export const isShared = ({ audience }: Pick<ContentSummary, "audience">): boolean =>
  audience === "all_players" || audience === "selected_players";

const RECENT = 10;

/** The last notes that the person may read. */
export function useRecentNotes() {
  const call = useCall();
  const { campaignId } = useCampaign();
  return useCampaignRead(["notes", "recent"], async (signal) => {
    const input = { params: { campaignId }, query: { limit: RECENT } };
    return (await call("GET /campaigns/{campaignId}/content", input, { signal })).content;
  });
}

/** Shows a note to all players, or takes it back to the GMs. */
export function useReveal(onDone: (note: Content) => void) {
  const { campaignId } = useCampaign();
  const client = useQueryClient();
  const change = useChange("PATCH /content/{contentId}", {
    onDone,
    after: () => client.invalidateQueries({ queryKey: campaignKey(campaignId, "notes") }),
  });
  return {
    ...change,
    show: ({ contentId, revision }: Pick<ContentSummary, "contentId" | "revision">, audience: NoteAudience) =>
      change.mutate({ params: { contentId }, body: { audience, expectedContentRevision: revision } }),
  };
}
