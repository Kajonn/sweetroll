import type { CampaignOverview } from "@sweetroll/contracts";
import { createContext, useContext } from "react";
import { type Live, useLiveRead } from "./data.ts";

/** What every screen of a campaign needs to show its part and to change it. */
export type CampaignPlace = Live & {
  readonly campaignId: string;
  /** The address of its first screen. The others are below it. */
  readonly home: string;
  readonly overview: CampaignOverview;
  /** Whoever looks at it runs the campaign, alone or with others. */
  readonly gm: boolean;
  /** Something can be changed: the campaign is not archived. */
  readonly open: boolean;
  /** The server can be reached. Without it nothing in a campaign can be changed. */
  readonly connected: boolean;
};

const CampaignContext = createContext<CampaignPlace | undefined>(undefined);
export const CampaignProvider = CampaignContext.Provider;

export function useCampaign(): CampaignPlace {
  const place = useContext(CampaignContext);
  if (place === undefined) throw new Error("There is no CampaignProvider.");
  return place;
}

/** Reads something of the campaign that is open, below its address in the cache. */
export const useCampaignRead = <Answer>(
  below: readonly string[],
  read: (signal: AbortSignal) => Promise<Answer>,
) => useLiveRead(useCampaign(), below, read);
