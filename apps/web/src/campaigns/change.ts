import type { CampaignOverview } from "@sweetroll/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CallInput, CallOutput, RouteKey } from "../api/call.ts";
import { untilCurrent, useKeyed } from "../api/change.ts";
import { useCall } from "../api/client.ts";
import { useCampaign } from "./CampaignContext.ts";
import { campaignKey, readOverview } from "./data.ts";

/** The commands that name the revision of the campaign that someone saw. */
type CampaignRoute = {
  [Key in RouteKey]: CallInput<Key> extends {
    readonly params: { campaignId: string };
    readonly body: { expectedCampaignRevision: number; idempotencyKey: string };
  }
    ? Key
    : never;
}[RouteKey];

type Rest<Part, Known extends string> = [Exclude<keyof Part, Known>] extends [never]
  ? undefined
  : Omit<Part, Known>;
/** What a command asks for. The campaign, its revision and the key are added here. */
export type CampaignChange<Key extends RouteKey> =
  CallInput<Key> extends { readonly params: infer Params; readonly body: infer Body }
    ? {
        readonly params?: Rest<Params, "campaignId">;
        readonly body?: Rest<Body, "expectedCampaignRevision" | "idempotencyKey">;
      }
    : never;

/**
 * Changes something in the campaign that is open. Someone else may have changed
 * another thing in it since; then the command is sent again, with the revision
 * that the campaign has now. With `overwrites` it is not: the change
 * would replace a text that the person has not seen.
 */
export function useCampaignChange<Key extends RouteKey>(
  route: Key & CampaignRoute,
  {
    onDone,
    touches = [],
    overwrites = false,
    renew = async (change) => change,
  }: {
    onDone?: (answer: CallOutput<Key>, change: CampaignChange<Key>) => void;
    /** The reads of the campaign that show something else afterwards, besides the overview. */
    touches?: readonly string[];
    overwrites?: boolean;
    /** Puts what is known now into a change that is sent again, such as the revision of a character. */
    renew?: (change: CampaignChange<Key>, overview: CampaignOverview) => Promise<CampaignChange<Key>>;
  } = {},
) {
  const { campaignId } = useCampaign();
  const call = useCall();
  const client = useQueryClient();
  const ask = useKeyed(route);
  const key = campaignKey(campaignId, "overview");
  const send = (change: { params?: object; body?: object }) =>
    ask({
      params: { ...change.params, campaignId },
      body: {
        ...change.body,
        expectedCampaignRevision: client.getQueryData<CampaignOverview>(key)?.campaign.revision,
      },
    });
  // The types hold for whoever calls this; inside, the route is not known.
  const sendAgain = (change: CampaignChange<Key>): Promise<unknown> => {
    let now = change;
    let known: number | undefined;
    return untilCurrent(
      () => send(now as object),
      async () => {
        if (overwrites) return false;
        const overview = await client.fetchQuery({
          queryKey: key,
          queryFn: ({ signal }) => readOverview(call, campaignId, signal),
          // What is here is known to be old.
          staleTime: 0,
        });
        // The campaign is as it was, so something else is in the way.
        if (known === overview.campaign.revision) return false;
        known = overview.campaign.revision;
        now = await renew(now, overview);
        return true;
      },
    );
  };
  return useMutation({
    mutationFn: (change: CampaignChange<Key>) => sendAgain(change) as Promise<CallOutput<Key>>,
    onSuccess: (answer, change) => onDone?.(answer, change),
    onSettled: () =>
      Promise.all(
        ["overview", ...touches].map((area) =>
          client.invalidateQueries({ queryKey: campaignKey(campaignId, area) }),
        ),
      ),
  });
}
