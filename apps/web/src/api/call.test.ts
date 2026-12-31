import { describe, expect, it, vi } from "vitest";
import { address, ApiError, createCall } from "./call.ts";

const answer = (body: unknown, init: ResponseInit = {}) =>
  new Response(body === undefined ? null : typeof body === "string" ? body : JSON.stringify(body), init);

const failure = async (run: Promise<unknown>): Promise<ApiError> => {
  const error = await run.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
};

describe("a call", () => {
  it("fills in the address and sends the body", async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => answer({ character: {} }));
    const call = createCall({ fetch: fetch as unknown as typeof globalThis.fetch });
    await call("GET /characters/{characterId}/play", { params: { characterId: "a b" } });
    expect(fetch.mock.calls[0]?.[0]).toBe("/api/v1/characters/a%20b/play");
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: "GET", credentials: "same-origin" });
    expect(fetch.mock.calls[0]?.[1].headers).toBeUndefined();

    await call("PATCH /session/preferences", { body: { theme: "dark", idempotencyKey: "k" } });
    expect(fetch.mock.calls[1]?.[1]).toMatchObject({
      body: '{"theme":"dark","idempotencyKey":"k"}',
      headers: { "content-type": "application/json" },
    });
  });

  it("leaves out what was not asked for", () => {
    expect(address("/characters", {}, { limit: 5, cursor: undefined })).toBe("/api/v1/characters?limit=5");
    expect(address("/dev/signin/codes")).toBe("/api/dev/signin/codes");
    expect(() => address("/characters/{characterId}")).toThrow("needs characterId");
  });

  it("knows a refusal from an answer that never came", async () => {
    const refused = createCall({
      fetch: async () =>
        answer(
          {
            error: { code: "conflict", message: "Changed.", details: { latestRevision: 4 } },
            requestId: "r1",
          },
          { status: 409 },
        ),
    });
    const conflict = await failure(refused("GET /session"));
    expect(conflict).toMatchObject({ code: "conflict", status: 409, requestId: "r1", passing: false });
    expect(conflict.details).toEqual({ latestRevision: 4 });

    const lost = createCall({ fetch: () => Promise.reject(new TypeError("failed")) });
    expect(await failure(lost("GET /session"))).toMatchObject({ code: "unreachable", passing: true });

    const busy = createCall({
      fetch: async () => answer("<h1>502</h1>", { status: 502, headers: { "retry-after": "3" } }),
    });
    expect(await failure(busy("GET /session"))).toMatchObject({
      status: 502,
      passing: true,
      retryAfterMs: 3000,
    });
  });

  it("does not take the page of a hotel's network for an answer", async () => {
    const call = createCall({ fetch: async () => answer("<html>Pay for Wi-Fi</html>") });
    expect(await failure(call("GET /session"))).toMatchObject({ code: "unreachable" });
  });

  it("tells when the sign-in is over", async () => {
    const onUnauthenticated = vi.fn();
    const call = createCall({ fetch: async () => answer({}, { status: 401 }), onUnauthenticated });
    await failure(call("GET /personal-tokens"));
    expect(onUnauthenticated).toHaveBeenCalledOnce();
  });

  it("gives up after a while, and at once when nobody waits any more", async () => {
    const never: typeof globalThis.fetch = (_url, init) =>
      new Promise((_resolve, reject) =>
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
      );
    const call = createCall({ fetch: never });
    expect(await failure(call("GET /session", {}, { timeoutMs: 5 }))).toMatchObject({ code: "unreachable" });
    const gone = new AbortController();
    const waiting = call("GET /session", {}, { signal: gone.signal });
    gone.abort();
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
  });
});
