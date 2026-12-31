import type { Media, SceneState, ShownScene } from "@sweetroll/contracts";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { type ChangeHub, startChangeHub } from "../kernel/change-hub.ts";
import { buildTestApi, clientFor, GENEROUS_LIMITS, key, type TestClient } from "../testing/api.ts";
import { openTestTable, type TestTable } from "../testing/campaigns.ts";
import { publishRules } from "../testing/characters.ts";
import { withinOneMinute } from "../testing/clock.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../testing/database.ts";
import { displayWith, pair, redeem, type TestDisplay } from "../testing/displays.ts";
import { createTestAssets, picture, type TestAssets } from "../testing/images.ts";
import { type Following, follow, serve } from "../testing/streams.ts";
import { DEFAULT_RATE_LIMITS } from "./rate-limits.ts";

const LEFT = { x: 0.25, y: 0.5, r: 0.25 };

describe.skipIf(!hasTestDatabase)("displays", () => {
  let db: TestDatabase;
  let hub: ChangeHub;
  let app: FastifyInstance;
  let assets: TestAssets;
  let base: string;
  let gm: TestClient;
  let versionId: string;
  let table: TestTable;
  let yard: string;
  let display: TestDisplay;
  const following: Following[] = [];

  async function made<T>(answer: Promise<{ status: number; body: T }>): Promise<T> {
    const { status, body } = await answer;
    if (status >= 300) throw new Error(`answered ${status}: ${JSON.stringify(body)}`);
    return body;
  }
  const newDisplay = async () =>
    pair(app, (await made(gm.call<{ code: string }>("POST", `${table.path}/display-codes`))).code);

  /** A scene with a revealed left half, a token there and one in the dark. */
  async function newScene() {
    let scene = await made(
      gm.call<SceneState>("POST", `${table.path}/scenes`, { backgroundFileId: yard, ...key() }),
    );
    const path = `/scenes/${scene.sceneId}`;
    const change = async (method: string, below: string, body: object = {}) => {
      const sent = { expectedSceneRevision: scene.revision, ...key(), ...body };
      scene = await made(gm.call<SceneState>(method, path + below, sent));
      return scene;
    };
    const place = async (label: string, x: number, visible = true) => {
      const token = { label, x, y: 0.5, size: 0.1, visible, imageFileId: yard };
      return (await change("POST", "/tokens", token)).tokens.at(-1)?.tokenId as string;
    };
    const draw = (mode: "reveal" | "conceal", dab = LEFT) =>
      change("POST", "/fog-edits", { op: { mode, runs: [dab] } });
    await draw("reveal");
    return {
      sceneId: scene.sceneId,
      change,
      draw,
      silt: await place("Silt", 0.25),
      eel: await place("Eel", 0.75),
      ghost: await place("Ghost", 0.3, false),
      under: ({ displayId }: TestDisplay) => `/displays/${displayId}/scenes/${scene.sceneId}`,
      revision: () => scene.revision,
    };
  }

  async function watch(path: string, headers: Record<string, string>): Promise<Following> {
    const stream = await follow(`${base}${path}/events`, headers);
    following.push(stream);
    return stream;
  }
  const scenesOf = ({ events }: Following) =>
    events.filter(({ event }) => event === "scene").map(({ data }) => data as ShownScene);

  beforeAll(async () => {
    db = await createTestDatabase();
    assets = await createTestAssets(db.pool);
    hub = await startChangeHub({
      databaseUrl: db.url,
      reportError(error) {
        throw error;
      },
    });
    ({ app } = await buildTestApi(db.pool, { rateLimits: GENEROUS_LIMITS, assets: assets.store, hub }));
    base = await serve(app);
    gm = await clientFor(app, "gm");
    ({ versionId } = await publishRules(db.pool, gm));
    table = await openTestTable(gm, versionId);
    yard = (
      await made(
        gm.call<Media>("POST", `${table.path}/images`, {
          name: "Yard",
          contentType: "image/png",
          dataBase64: (await picture("#ff0000")).toString("base64"),
          ...key(),
        }),
      )
    ).fileId;
    display = await newDisplay();
  });
  afterEach(() => {
    for (const stream of following.splice(0)) stream.close();
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await app?.close();
    await hub?.close();
    await db?.drop();
    await assets?.remove();
  });

  it("names nothing that is hidden", async () => {
    const scene = await newScene();
    const stream = await watch(scene.under(display), display.headers);
    await vi.waitFor(() => expect(scenesOf(stream)).toHaveLength(1));
    const [shown] = scenesOf(stream);
    expect(shown?.tokens.map(({ label }) => label)).toEqual(["Silt"]);
    const said = JSON.stringify(stream.events);
    for (const secret of ["Eel", "Ghost", scene.eel, scene.ghost, table.campaignId, gm.userId]) {
      expect(said).not.toContain(secret);
    }
  });

  it("tells every change of its scene, and nothing of another", async () => {
    const [scene, other] = [await newScene(), await newScene()];
    const stream = await watch(scene.under(display), display.headers);
    await other.draw("conceal");
    await scene.change("PATCH", `/tokens/${scene.eel}`, { x: 0.2, y: 0.5 });
    await vi.waitFor(() => expect(scenesOf(stream).at(-1)?.sceneRevision).toBe(scene.revision()));
    expect(new Set(scenesOf(stream).map(({ sceneId }) => sceneId))).toEqual(new Set([scene.sceneId]));
    expect(
      scenesOf(stream)
        .at(-1)
        ?.tokens.map(({ label }) => label),
    ).toEqual(["Silt", "Eel"]);
  });

  it("follows the campaign from one scene to the next", async () => {
    const show = (sceneId: string | null) =>
      gm.call("PUT", `${table.path}/shown-scene`, { sceneId, ...key() });
    const [first, second] = [await newScene(), await newScene()];
    await made(show(null));
    const { headers, displayId } = display;
    const stream = await watch(`/displays/${displayId}`, headers);
    /** Every scene with its revision, and where the display went dark. */
    const said = () =>
      stream.events.map(({ event, data }) =>
        event === "scene" ? [(data as ShownScene).sceneId, (data as ShownScene).sceneRevision] : event,
      );
    await vi.waitFor(() => expect(said()).toEqual(["nothing"]));
    await first.draw("conceal");
    await made(show(first.sceneId));
    const one = [first.sceneId, first.revision()];
    await vi.waitFor(() => expect(said()).toEqual(["nothing", one]));
    // Of another scene it hears nothing until that one is shown.
    await second.draw("conceal");
    await made(show(second.sceneId));
    const two = [second.sceneId, second.revision()];
    await vi.waitFor(() => expect(said()).toEqual(["nothing", one, two]));
    await second.draw("reveal");
    const later = [second.sceneId, second.revision()];
    await vi.waitFor(() => expect(said()).toEqual(["nothing", one, two, later]));
    // The same scene as before is told again.
    await made(show(first.sceneId));
    await vi.waitFor(() => expect(said().at(-1)).toEqual(one));
    await made(show(null));
    await vi.waitFor(() => expect(said().at(-1)).toBe("nothing"));

    const other = await openTestTable(gm, versionId);
    const elsewhere = { sceneId: first.sceneId, ...key() };
    expect((await gm.call("PUT", `${other.path}/shown-scene`, elsewhere)).status).toBe(404);
    const wrong = await fetch(`${base}/displays/${displayId}/events`, {
      headers: { "x-display-secret": "x".repeat(43) },
    });
    expect(wrong.status).toBe(404);
  });

  it("ends the stream of a display that is revoked, and of no other", async () => {
    const scene = await newScene();
    const [revoked, stays] = [await newDisplay(), await newDisplay()];
    const streams = await Promise.all([revoked, stays].map((one) => watch(scene.under(one), one.headers)));
    await made(gm.call("POST", `${table.path}/displays/${revoked.displayId}/revoke`));
    await vi.waitFor(() => expect(streams[0]?.ended()).toBe(true));
    expect(streams[0]?.events.at(-1)).toEqual({ event: "revoked", data: {} });

    await scene.draw("conceal");
    await vi.waitFor(() =>
      expect(scenesOf(streams[1] as Following).at(-1)?.sceneRevision).toBe(scene.revision()),
    );
    expect(streams[1]?.ended()).toBe(false);
    expect((await watch(scene.under(revoked), revoked.headers)).status).toBe(404);
  });

  it("has two streams at most", async () => {
    const scene = await newScene();
    const one = await newDisplay();
    const open = () => watch(scene.under(one), one.headers);
    const first = await open();
    await open();
    expect((await open()).refusal?.error?.code).toBe("rate_limited");
    first.close();
    await vi.waitFor(async () => expect((await open()).status).toBe(200));
  });

  it("is refused in the same way for every reason", async () => {
    const scene = await newScene();
    const path = scene.under(display);
    const secret = display.headers["x-display-secret"] as string;
    const nobody = "00000000-0000-4000-8000-000000000000";
    const other = await newDisplay();
    const refused = [
      [display, scene.under(display).replace(scene.sceneId, nobody)],
      [
        displayWith(app, display.displayId, `${secret.slice(0, -1)}${secret.endsWith("A") ? "E" : "A"}`),
        path,
      ],
      [displayWith(app, display.displayId, ""), path],
      [displayWith(app, nobody, secret), path.replace(display.displayId, nobody)],
      [other, path],
    ] as const;
    for (const [asking, at] of refused) {
      for (const below of ["/events", "/image?rev=2", `/tokens/${scene.silt}/image?file=${yard}`]) {
        const { status, bytes } = await asking.get(at + below);
        expect([status, JSON.parse(bytes.toString()).error]).toEqual([
          404,
          { code: "not_found", message: "Not found." },
        ]);
      }
    }
    // A person's sign-in does not help either.
    expect((await gm.call("GET", `${path}/image?rev=2`)).status).toBe(404);
  });

  it("gives the art of a token that is shown, and no other image of the campaign", async () => {
    const scene = await newScene();
    const art = (tokenId: string, file = yard) =>
      display.get(`${scene.under(display)}/tokens/${tokenId}/image?file=${file}`);
    const { status, headers } = await art(scene.silt.toUpperCase());
    expect([status, headers["content-type"], headers["cache-control"]]).toEqual([
      200,
      "image/webp",
      "private, no-store",
    ]);
    for (const hidden of [scene.eel, scene.ghost]) expect((await art(hidden)).status).toBe(404);
    expect((await art(scene.silt, scene.silt)).status).toBe(404);
    // Its art was drawn before, which must not make a difference.
    await scene.draw("conceal");
    expect((await art(scene.silt)).status).toBe(404);
  });

  it("draws a map once, whoever asks for it", async () => {
    const scene = await newScene();
    const read = vi.spyOn(assets.store, "read");
    const displays = [display, await newDisplay(), await newDisplay()];
    const maps = await Promise.all(displays.map((one) => one.get(`${scene.under(one)}/image?rev=2`)));
    expect(maps.map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it.each([
    { what: "the display was revoked", other: false },
    { what: "the fog changed", other: true },
  ])("does not send a map when $what while it was drawn", async ({ other }) => {
    const scene = await newScene();
    const one = await newDisplay();
    const { read } = assets.store;
    vi.spyOn(assets.store, "read").mockImplementationOnce(async (...asked) => {
      if (other) await scene.draw("conceal");
      else await made(gm.call("POST", `${table.path}/displays/${one.displayId}/revoke`));
      return read(...asked);
    });
    expect((await one.get(`${scene.under(one)}/image?rev=2`)).status).toBe(404);
  });

  describe("limits", () => {
    let limited: FastifyInstance;

    beforeAll(async () => {
      ({ app: limited } = await buildTestApi(db.pool, {
        assets: assets.store,
        rateLimits: {
          ...DEFAULT_RATE_LIMITS,
          anonymousPerMinute: 4,
          displayReadsPerMinute: 6,
          pairingsPerMinute: 3,
          wrongCodesPerMinute: 5,
        },
      }));
    });
    afterAll(() => limited?.close());

    it("counts what displays ask for each on its own, and wrong secrets for their address", async () => {
      await withinOneMinute();
      const scene = await newScene();
      const statuses = async (one: TestDisplay, times: number) => {
        const seen: number[] = [];
        for (let time = 0; time < times; time += 1) {
          seen.push((await one.get(`${scene.under(one)}/image?rev=2`)).status);
        }
        return seen;
      };
      const at = (one: TestDisplay, address: string, secret = one.headers["x-display-secret"] as string) =>
        displayWith(limited, one.displayId, secret, address);
      const second = await newDisplay();
      expect(await statuses(at(display, "10.0.0.1"), 7)).toEqual([200, 200, 200, 200, 200, 200, 429]);
      expect(await statuses(at(second, "10.0.0.1"), 2)).toEqual([200, 200]);
      const wrong = "A".repeat(43);
      expect(await statuses(at(second, "10.0.0.2", wrong), 5)).toEqual([404, 404, 404, 404, 429]);
      expect(await statuses(at(second, "10.0.0.2"), 1)).toEqual([429]);
      expect(await statuses(at(second, "10.0.0.3"), 1)).toEqual([200]);
    });

    it("counts tries to pair for an address, and wrong codes for everyone", async () => {
      await withinOneMinute();
      const tries = async (address: string, times: number) => {
        const seen: number[] = [];
        for (let time = 0; time < times; time += 1) {
          seen.push((await redeem(limited, "ZZZZZZZZ", address)).statusCode);
        }
        return seen;
      };
      expect(await tries("10.0.1.1", 4)).toEqual([404, 404, 404, 429]);
      expect(await tries("10.0.1.2", 3)).toEqual([404, 404, 429]);
      // Guessing is over for this minute, but a right code still works.
      const { code } = await made(gm.call<{ code: string }>("POST", `${table.path}/display-codes`));
      const answer = await redeem(limited, code, "10.0.1.3");
      expect(answer.statusCode).toBe(200);
      expect((await redeem(limited, code, "10.0.1.3")).headers["retry-after"]).toEqual(expect.any(String));
    });
  });
});
