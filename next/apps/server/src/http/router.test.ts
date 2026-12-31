import { object, route, Text } from "@sweetroll/contracts";
import { describe, expect, it } from "vitest";

import { tokenPrincipal } from "../kernel/principal.ts";
import { createLogger } from "../platform/logging.ts";
import { buildApp } from "./app.ts";
import { createRouter, type Mount, requireContracts } from "./router.ts";
import { validatorCompiler } from "./validation.ts";

const read = route({
  id: "readThing",
  method: "GET",
  path: "/things/{thingId}",
  description: "Read a thing.",
  access: "systems:read",
  params: object({ thingId: Text }),
  success: { status: 200, schema: object({ name: Text }) },
});
const image = route({
  id: "readThingImage",
  method: "GET",
  path: "/things/{thingId}/image",
  description: "Read its image.",
  access: "signed_in",
  params: object({ thingId: Text }),
  success: { status: 200, binary: true },
});

async function app(options: { checkResponses: boolean; register: (mount: Mount) => void }) {
  return buildApp({
    logger: createLogger("silent"),
    database: { query: async () => ({ rows: [] }) },
    async registerApi(api) {
      api.setValidatorCompiler(validatorCompiler);
      requireContracts(api);
      api.decorateRequest("principal", undefined);
      api.addHook("onRequest", async (request) => {
        const scope = request.headers["x-scope"];
        if (typeof scope === "string") request.principal = tokenPrincipal("ada", [scope as "systems:read"]);
      });
      options.register(createRouter(api, { prefix: "/v1", checkResponses: options.checkResponses }));
    },
  });
}

const get = (url: string, scope?: string) => ({
  method: "GET" as const,
  url,
  headers: scope === undefined ? {} : { "x-scope": scope },
});

describe("contract router", () => {
  it("asks for a principal and for the contract's scope", async () => {
    const server = await app({
      checkResponses: true,
      register: (mount) => mount(read, async ({ params }) => ({ name: params.thingId })),
    });
    const anonymous = await server.inject(get("/api/v1/things/a"));
    expect([anonymous.statusCode, anonymous.json().error.code]).toEqual([401, "unauthenticated"]);
    const wrong = await server.inject(get("/api/v1/things/a", "characters:write"));
    expect([wrong.statusCode, wrong.json().error]).toEqual([
      403,
      expect.objectContaining({ code: "insufficient_scope", details: { scope: "systems:read" } }),
    ]);
    // A write scope includes reading the same area.
    const right = await server.inject(get("/api/v1/things/a", "systems:write"));
    expect(right.json()).toEqual({ name: "a" });
  });

  it("refuses to send what the contract does not promise, where answers are checked", async () => {
    const register = (mount: Mount) => mount(read, async () => ({ name: "a", secret: "b" }));
    const checked = await app({ checkResponses: true, register });
    expect((await checked.inject(get("/api/v1/things/a", "systems:read"))).statusCode).toBe(500);
    const unchecked = await app({ checkResponses: false, register });
    expect((await unchecked.inject(get("/api/v1/things/a", "systems:read"))).statusCode).toBe(200);
  });

  it("sends images as private bytes that cannot run anything", async () => {
    const server = await app({
      checkResponses: true,
      register: (mount) =>
        mount(image, async () => ({ contentType: "image/png", bytes: Buffer.from([1, 2]) })),
    });
    const answer = await server.inject(get("/api/v1/things/a/image", "characters:read"));
    expect(answer.rawPayload).toEqual(Buffer.from([1, 2]));
    expect(answer.headers).toMatchObject({
      "content-type": "image/png",
      "cache-control": "private, no-store",
      "content-security-policy": "default-src 'none'; sandbox",
      "x-content-type-options": "nosniff",
    });
  });

  it("does not start with a route that has no contract", async () => {
    const start = buildApp({
      logger: createLogger("silent"),
      database: { query: async () => ({ rows: [] }) },
      registerApi(api) {
        requireContracts(api);
        api.get("/v1/loose", async () => ({}));
      },
    });
    await expect(start).rejects.toThrow("/api/v1/loose has no contract");
  });
});
