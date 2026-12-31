import type { CampaignOverview } from "@sweetroll/contracts";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, type Call } from "../api/call.ts";
import { CallProvider, createQueryClient } from "../api/client.ts";
import { OVERVIEW } from "../testing/campaign.tsx";
import { QueryClientProvider } from "@tanstack/react-query";
import { CampaignProvider } from "./CampaignContext.ts";
import { useCampaignChange } from "./change.ts";
import { campaignKey } from "./data.ts";

type Sent = { expectedCampaignRevision: number; idempotencyKey: string; title: string };
let sent: Sent[];
let revision: number;
/** How many others are faster each time. With -1 the server refuses it whatever its revision is. */
let others: number;

/** A server on which someone else changed the campaign in the meantime. */
const call = (async (route: string, { body }: { body: Sent }) => {
  const overview = { ...OVERVIEW, campaign: { ...OVERVIEW.campaign, revision } };
  if (route.endsWith("/overview")) return overview;
  sent.push(body);
  if (others < 0) throw new ApiError("conflict", "It is archived.", 409);
  if (others > 0) {
    others -= 1;
    revision += 1;
  }
  if (body.expectedCampaignRevision !== revision) throw new ApiError("conflict", "Changed.", 409);
  revision += 1;
  return overview.campaign;
}) as unknown as Call;

function renamed(options: Parameters<typeof useCampaignChange<"PATCH /campaigns/{campaignId}">>[1]) {
  const client = createQueryClient();
  client.setQueryData<CampaignOverview>(campaignKey("g1", "overview"), OVERVIEW);
  const place = { campaignId: "g1", overview: OVERVIEW } as never;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <CallProvider value={call}>
      <QueryClientProvider client={client}>
        <CampaignProvider value={place}>{children}</CampaignProvider>
      </QueryClientProvider>
    </CallProvider>
  );
  return renderHook(() => useCampaignChange("PATCH /campaigns/{campaignId}", options), { wrapper });
}

beforeEach(() => {
  sent = [];
  others = 0;
  revision = OVERVIEW.campaign.revision;
});
afterEach(cleanup);

describe("a change of a campaign", () => {
  it("names the revision that was seen", async () => {
    const { result } = renamed({});
    act(() => result.current.mutate({ body: { title: "Ten Gates" } }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(sent).toMatchObject([{ expectedCampaignRevision: 7, title: "Ten Gates" }]);
  });

  it("is sent again when something else changed since, with what is known by then", async () => {
    revision = 9;
    const { result } = renamed({
      renew: async (change, { campaign }) => ({ ...change, body: { title: `Gate ${campaign.revision}` } }),
    });
    act(() => result.current.mutate({ body: { title: "Ten Gates" } }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(sent.map(({ expectedCampaignRevision, title }) => [expectedCampaignRevision, title])).toEqual([
      [7, "Ten Gates"],
      [9, "Gate 9"],
    ]);
    expect(sent[0]?.idempotencyKey).not.toBe(sent[1]?.idempotencyKey);
  });

  it("gets through while others go on changing the campaign", async () => {
    others = 3;
    const { result } = renamed({});
    act(() => result.current.mutate({ body: { title: "Ten Gates" } }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(sent.map(({ expectedCampaignRevision }) => expectedCampaignRevision)).toEqual([7, 8, 9, 10]);
  });

  it("stops when something else than the campaign is in the way", async () => {
    others = -1;
    const { result } = renamed({});
    act(() => result.current.mutate({ body: { title: "Ten Gates" } }));
    await waitFor(() => expect(result.current.error).toMatchObject({ code: "conflict" }));
    expect(sent).toHaveLength(2);
  });

  it("stops at a conflict when it would replace what someone else wrote", async () => {
    revision = 9;
    const { result } = renamed({ overwrites: true });
    act(() => result.current.mutate({ body: { title: "Ten Gates" } }));
    await waitFor(() => expect(result.current.error).toMatchObject({ code: "conflict" }));
    expect(sent).toHaveLength(1);
  });
});
