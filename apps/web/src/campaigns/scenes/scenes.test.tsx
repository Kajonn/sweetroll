import type { Scene } from "@sweetroll/contracts";
import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, type Call } from "../../api/call.ts";
import { CallProvider, createQueryClient } from "../../api/client.ts";
import type { FogStroke } from "../../scenes/fog.ts";
import { CampaignProvider } from "../CampaignContext.ts";
import { campaignKey } from "../data.ts";
import { type SceneChange, useSceneChanges } from "./scenes.ts";

type Body = { expectedSceneRevision: number; idempotencyKey: string; op: FogStroke };

/** A server with one scene, which behaves as the real one does. */
function fakeServer() {
  const receipts = new Map<string, unknown>();
  const server = {
    scene: { sceneId: "mill", revision: 1, backgroundFileId: "map", fog: [], tokens: [] } as unknown as Scene,
    sent: [] as Body[],
    reads: 0,
    /** The answer gets lost, after the server did what it was asked. */
    losesAnswers: false,
    add(stroke: FogStroke) {
      const { scene } = server;
      server.scene = { ...scene, revision: scene.revision + 1, fog: [...scene.fog, stroke] };
    },
    call: (async (route: string, { body }: { body: Body }) => {
      await Promise.resolve();
      if (route === "GET /scenes/{sceneId}") {
        server.reads += 1;
        return server.scene;
      }
      server.sent.push(body);
      const { fog, ...before } = server.scene;
      if (!receipts.has(body.idempotencyKey)) {
        if (body.expectedSceneRevision !== before.revision) throw new ApiError("conflict", "Changed.", 409);
        server.add(body.op);
        const { fog: _, ...answer } = server.scene;
        receipts.set(body.idempotencyKey, answer);
      }
      if (server.losesAnswers) throw new ApiError("unreachable", "No answer.", 0);
      return receipts.get(body.idempotencyKey);
    }) as unknown as Call,
  };
  return server;
}

let server: ReturnType<typeof fakeServer>;
let client: QueryClient;
let done: string[];
const known = () => client.getQueryData<Scene>(campaignKey("g1", "scene", "mill"));
const strokes = (scene: Scene | undefined) => scene?.fog.map(({ runs }) => runs[0]?.x);
const at = (x: number): FogStroke => ({ mode: "reveal", runs: [{ x, y: 0.5, r: 0.1 }] });
const reveal = (x: number, more: Partial<SceneChange> = {}): SceneChange => ({
  route: "POST /scenes/{sceneId}/fog-edits",
  body: { op: at(x) },
  stroke: at(x),
  fits: () => true,
  onDone: () => done.push(`${x}`),
  ...more,
});

function changes() {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <CallProvider value={server.call}>
      <QueryClientProvider client={client}>
        <CampaignProvider value={{ campaignId: "g1" } as never}>{children}</CampaignProvider>
      </QueryClientProvider>
    </CallProvider>
  );
  return renderHook(() => useSceneChanges("mill"), { wrapper }).result;
}

beforeEach(() => {
  server = fakeServer();
  client = createQueryClient();
  client.setQueryData(campaignKey("g1", "scene", "mill"), server.scene);
  done = [];
});
afterEach(cleanup);

describe("changes of a scene", () => {
  it("go one after the other, and the scene is known from their answers", async () => {
    const result = changes();
    await act(async () => {
      void result.current.change(reveal(0.1));
      void result.current.change(reveal(0.2));
      await result.current.change(reveal(0.3));
    });
    expect(server.sent.map(({ expectedSceneRevision }) => expectedSceneRevision)).toEqual([1, 2, 3]);
    expect(done).toEqual(["0.1", "0.2", "0.3"]);
    expect(strokes(known())).toEqual([0.1, 0.2, 0.3]);
    expect([known()?.revision, server.reads, result.current.busy]).toEqual([4, 0, false]);
  });

  it("go through when another GM changed something else", async () => {
    server.add(at(0.9));
    const result = changes();
    await act(() => result.current.change(reveal(0.1)));
    expect(result.current.error).toBeUndefined();
    expect(strokes(known())).toEqual([0.9, 0.1]);
    expect(server.sent[0]?.idempotencyKey).not.toBe(server.sent[1]?.idempotencyKey);
  });

  it("stop when they mean something else by now, and show what is there", async () => {
    server.add(at(0.9));
    const result = changes();
    await act(() => result.current.change(reveal(0.1, { fits: () => false })));
    expect(result.current.error).toMatchObject({ code: "conflict" });
    // The same again would end the same way.
    expect(result.current.again).toBeUndefined();
    expect(strokes(known())).toEqual([0.9]);
    expect(done).toEqual([]);
    // The next one starts anew.
    await act(() => result.current.change(reveal(0.2)));
    expect(result.current.error).toBeUndefined();
    expect(strokes(known())).toEqual([0.9, 0.2]);
  });

  it("are made once when their answer was lost", async () => {
    server.losesAnswers = true;
    const result = changes();
    await act(() => result.current.change(reveal(0.1)));
    expect(result.current.error).toMatchObject({ code: "unreachable" });
    server.losesAnswers = false;
    act(() => result.current.again?.());
    await waitFor(() => expect(done).toEqual(["0.1"]));
    expect(new Set(server.sent.map(({ idempotencyKey }) => idempotencyKey)).size).toBe(1);
    expect(strokes(server.scene)).toEqual([0.1]);
    expect(strokes(known())).toEqual([0.1]);
    expect(result.current.error).toBeUndefined();
  });
});
