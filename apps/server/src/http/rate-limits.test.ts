import type { FastifyInstance, InjectOptions } from "fastify";
import { sessionPrincipal } from "../kernel/principal.ts";
import { createLogger } from "../platform/logging.ts";
import { withinOneMinute } from "../testing/clock.ts";
import { createTestDatabase, hasTestDatabase, insertUser, type TestDatabase } from "../testing/database.ts";
import { buildApp } from "./app.ts";
import {
  chargeWrite,
  DEFAULT_RATE_LIMITS,
  MinuteCounter,
  type RateLimits,
  registerRateLimits,
} from "./rate-limits.ts";

describe("MinuteCounter", () => {
  it("allows the limit per key and minute, then refuses until the next minute", () => {
    const counter = new MinuteCounter(2);
    const minute = 60_000 * 1000;
    expect([counter.take("a", minute), counter.take("a", minute + 1), counter.take("a", minute + 2)]).toEqual(
      [true, true, false],
    );
    expect(counter.take("b", minute + 3)).toBe(true);
    expect(counter.take("a", minute + 60_000)).toBe(true);
  });
});

describe.skipIf(!hasTestDatabase)("rate limits", () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db?.drop();
  });

  beforeEach(withinOneMinute);

  const limits: RateLimits = {
    ...DEFAULT_RATE_LIMITS,
    readsPerMinute: 3,
    anonymousPerMinute: 2,
    writesPerMinute: { write: 3, validate: 1, publish: 2, upload: 1 },
  };

  // The real hook with a stand-in principal taken from a header.
  async function limitedApp(): Promise<FastifyInstance> {
    return buildApp({
      logger: createLogger("silent"),
      database: db.pool,
      async registerApi(api) {
        api.decorateRequest("principal", undefined);
        api.addHook("onRequest", async (request) => {
          const user = request.headers["x-user"];
          if (typeof user === "string") request.principal = sessionPrincipal(user);
        });
        registerRateLimits(api, { pool: db.pool, limits });
        api.get("/thing", async () => ({ ok: true }));
        api.post("/thing", async () => ({ ok: true }));
        api.post("/publish", { config: { rateBucket: "publish" } }, async () => ({ ok: true }));
      },
    });
  }

  async function statuses(app: FastifyInstance, count: number, request: InjectOptions) {
    const result: number[] = [];
    for (let i = 0; i < count; i += 1) result.push((await app.inject(request)).statusCode);
    return result;
  }

  it("limits reads per user in the process, without writing to the database", async () => {
    const app = await limitedApp();
    const user = await insertUser(db.pool);
    const other = await insertUser(db.pool);

    const mine = await statuses(app, 4, { method: "GET", url: "/api/thing", headers: { "x-user": user } });
    const theirs = await statuses(app, 1, { method: "GET", url: "/api/thing", headers: { "x-user": other } });
    const refused = await app.inject({ method: "GET", url: "/api/thing", headers: { "x-user": user } });
    const rows = await db.pool.query("SELECT 1 FROM rate_limits WHERE user_id = $1", [user]);

    expect(mine).toEqual([200, 200, 200, 429]);
    expect(theirs).toEqual([200]);
    expect(refused.json().error.code).toBe("rate_limited");
    expect(Number(refused.headers["retry-after"])).toBeGreaterThan(0);
    expect(rows.rowCount).toBe(0);
    await app.close();
  });

  it("limits writes per user in PostgreSQL, shared by every app instance", async () => {
    const first = await limitedApp();
    const second = await limitedApp();
    const user = await insertUser(db.pool);
    const request = { method: "POST", url: "/api/thing", headers: { "x-user": user }, payload: {} } as const;

    const fromFirst = await statuses(first, 2, request);
    const fromSecond = await statuses(second, 2, request);

    expect([...fromFirst, ...fromSecond]).toEqual([200, 200, 200, 429]);
    await first.close();
    await second.close();
  });

  it("spends a special bucket and the general one, refunding the special unit when the general one is spent", async () => {
    const app = await limitedApp();
    const user = await insertUser(db.pool);
    const publish = {
      method: "POST",
      url: "/api/publish",
      headers: { "x-user": user },
      payload: {},
    } as const;
    const ordinary = { method: "POST", url: "/api/thing", headers: { "x-user": user }, payload: {} } as const;

    expect(await statuses(app, 3, publish)).toEqual([200, 200, 429]);
    expect(await statuses(app, 2, ordinary)).toEqual([200, 429]);

    const special = await insertUser(db.pool);
    const spend = { ...ordinary, headers: { "x-user": special } };
    await statuses(app, 3, spend);
    const refused = await app.inject({ ...publish, headers: { "x-user": special } });
    const rows = await db.pool.query<{ bucket: string; hits: number }>(
      "SELECT bucket, hits FROM rate_limits WHERE user_id = $1 ORDER BY bucket",
      [special],
    );

    expect(refused.statusCode).toBe(429);
    expect(rows.rows).toEqual([{ bucket: "write", hits: 3 }]);
    await app.close();
  });

  it("limits requests without a principal per address", async () => {
    const app = await limitedApp();
    expect(await statuses(app, 3, { method: "GET", url: "/api/thing" })).toEqual([200, 200, 429]);
    await app.close();
  });

  it("starts a new count in a new database minute", async () => {
    const user = await insertUser(db.pool);
    expect(await chargeWrite(db.pool, user, "upload", 1)).toBeInstanceOf(Date);
    expect(await chargeWrite(db.pool, user, "upload", 1)).toBeUndefined();

    await db.pool.query(
      "UPDATE rate_limits SET window_at = window_at - interval '1 minute' WHERE user_id = $1",
      [user],
    );

    expect(await chargeWrite(db.pool, user, "upload", 1)).toBeInstanceOf(Date);
  });
});
