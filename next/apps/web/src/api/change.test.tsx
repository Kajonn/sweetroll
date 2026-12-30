// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type Call } from "./call.ts";
import { useChange } from "./change.ts";
import { CallProvider, createQueryClient } from "./client.ts";
import { allPages } from "./pages.ts";

const lost = new ApiError("unreachable", "", 0);

function setUp(...answers: (object | ApiError)[]) {
  const call = vi.fn(async (_route: string, _input: { body: { idempotencyKey: string } }) => {
    const answer = answers.shift();
    if (answer instanceof ApiError) throw answer;
    return answer;
  });
  const client = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <CallProvider value={call as unknown as Call}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </CallProvider>
  );
  const keys = () => call.mock.calls.map(([, { body }]) => body.idempotencyKey);
  return { call, client, keys, wrapper };
}

const rename = (name: string) => ({
  params: { characterId: "c1" },
  body: { command: "rename" as const, name, expectedRevision: 1 },
});

describe("a change that needs a connection", () => {
  it("is asked for with the same key until an answer comes", async () => {
    const { keys, wrapper } = setUp(lost, lost, { revision: 2 }, { revision: 3 });
    const { result } = renderHook(() => useChange("PATCH /characters/{characterId}"), { wrapper });
    const ask = (name: string) => act(() => result.current.mutateAsync(rename(name)).catch(() => {}));
    await ask("Rowan");
    await waitFor(() => expect(result.current.error).toBe(lost));
    await ask("Bramble");
    await ask("Bramble");
    await ask("Bramble");
    const [first, second, third, fourth] = keys();
    expect(second).not.toBe(first);
    expect(third).toBe(second);
    expect(fourth).not.toBe(third);
  });

  it("is refused at once without a network, and renews what it touches", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    window.dispatchEvent(new Event("offline"));
    const { client, wrapper } = setUp(lost);
    client.setQueryData(["library", "active"], []);
    const { result } = renderHook(
      () => useChange("POST /characters/{characterId}/duplicate", { touches: [["library"]] }),
      { wrapper },
    );
    act(() => result.current.mutate({ params: { characterId: "c1" } }));
    await waitFor(() => expect(result.current.error).toBe(lost));
    expect(client.getQueryState(["library", "active"])?.isInvalidated).toBe(true);
    window.dispatchEvent(new Event("online"));
    vi.restoreAllMocks();
  });
});

it("reads a list to its last page", async () => {
  const pages = [
    { items: [1, 2], nextCursor: "a" },
    { items: [3], nextCursor: null },
  ];
  const read = vi.fn(async (_cursor: string | undefined) => pages.shift() ?? { items: [], nextCursor: null });
  expect(await allPages(read)).toEqual([1, 2, 3]);
  expect(read.mock.calls).toEqual([[undefined], ["a"]]);
});
