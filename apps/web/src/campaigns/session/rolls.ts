import type { ApplicableRolls, CampaignActivity } from "@sweetroll/contracts";
import { useCall } from "../../api/client.ts";
import { texts } from "../../i18n/texts.ts";
import { useCampaign, useCampaignRead } from "../CampaignContext.ts";

const t = texts("tableRolls", {
  title: "{character}: {action}",
  ofItem: "{character}: {item}, {action}",
});

export type TableEvent = CampaignActivity["events"][number];
export type TableRoll = TableEvent & { readonly roll: NonNullable<TableEvent["roll"]> };

const LATEST = 30;

/** The last things that happened at the table, as far as the person may see them. */
export function useLatest() {
  const call = useCall();
  const { campaignId } = useCampaign();
  return useCampaignRead(["activity"], (signal) =>
    call(
      "GET /campaigns/{campaignId}/activity",
      { params: { campaignId }, query: { limit: LATEST } },
      { signal },
    ),
  );
}

export const isRoll = (event: TableEvent): event is TableRoll => event.roll !== undefined;

/** What a roll at the table is called: who, and what they did. */
export function tableTitle({ character, action, roll }: TableRoll): string {
  if (character === null) return roll.output;
  const { name: item } = action?.item ?? {};
  const did = { character: character.name, action: action?.name ?? roll.output };
  return item === undefined || item === action?.name ? t("title", did) : t("ofItem", { ...did, item });
}

/** The rolls whose total can be put on a resource. */
export const applicable = (events: readonly TableEvent[]): ApplicableRolls["rolls"] =>
  events
    .filter(isRoll)
    .filter(({ roll }) => roll.total > 0 && roll.breakdown.cards === undefined)
    .flatMap((event) =>
      event.sourceRollId === null
        ? []
        : { rollId: event.sourceRollId, output: tableTitle(event), total: event.roll.total },
    );
