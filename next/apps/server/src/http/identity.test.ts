import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { buildTestApi, cookieFrom, issueToken, SAME_ORIGIN, signIn } from "../testing/api.ts";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "../testing/database.ts";

describe.skipIf(!hasTestDatabase)("identity API", () => {
  let db: TestDatabase;
  let app: FastifyInstance;

  beforeAll(async () => {
    db = await createTestDatabase();
    ({ app } = await buildTestApi(db.pool, { auth: { allowedOrigins: ["https://editor.example.com"] } }));
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  const session = (cookie?: string) =>
    app.inject({ method: "GET", url: "/api/v1/session", headers: cookie ? { cookie } : {} });

  describe("sign-in and the session", () => {
    it("signs in, sets an HttpOnly cookie and returns the user with default preferences", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/dev/signin",
        payload: { code: "code-ada", redirectUri: "http://localhost/cb" },
      });
      expect(response.statusCode).toBe(200);
      expect(String(response.headers["set-cookie"])).toMatch(
        /^sweetroll_session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax/,
      );
      const cookie = cookieFrom(response.headers["set-cookie"]);

      const view = await session(cookie);

      expect(view.json()).toEqual({
        state: "authenticated",
        via: "session",
        scopes: expect.arrayContaining(["characters:write", "campaigns:read"]),
        user: { id: response.json().userId, displayName: "Ada", locale: "en" },
        preferences: { theme: null, show3dDice: true, diceColor: "#4c79c9" },
        simulatedDice: false,
      });
      expect(view.headers["cache-control"]).toBe("no-store");
    });

    it("keeps one user per identity and rotates the session on each sign-in", async () => {
      const first = await signIn(app, "bob");
      const again = await app.inject({
        method: "POST",
        url: "/api/dev/signin",
        headers: { cookie: first.cookie, origin: SAME_ORIGIN },
        payload: { code: "code-bob", redirectUri: "http://localhost/cb" },
      });

      expect(again.json().userId).toBe(first.userId);
      expect((await session(first.cookie)).json()).toEqual({ state: "anonymous" });
      expect((await session(cookieFrom(again.headers["set-cookie"]))).json()).toMatchObject({
        state: "authenticated",
      });
    });

    it("refuses an invalid code", async () => {
      const response = await app.inject({
        method: "POST",
        url: "/api/dev/signin",
        payload: { code: "nope", redirectUri: "http://localhost/cb" },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe("bad_request");
    });

    it("is anonymous without a cookie and clears an unknown one", async () => {
      expect((await session()).json()).toEqual({ state: "anonymous" });
      const unknown = await session(`sweetroll_session=${"x".repeat(43)}`);
      expect(unknown.json()).toEqual({ state: "anonymous" });
      expect(String(unknown.headers["set-cookie"])).toContain("Max-Age=0");
    });

    it("reports an expired session separately and clears it", async () => {
      const { cookie, userId } = await signIn(app, "cara");
      await db.pool.query("UPDATE sessions SET expires_at = now() - interval '1 minute' WHERE user_id = $1", [
        userId,
      ]);

      const expired = await session(cookie);
      const write = await app.inject({
        method: "PATCH",
        url: "/api/v1/session/preferences",
        headers: { cookie, origin: SAME_ORIGIN },
        payload: { idempotencyKey: randomUUID(), theme: "dark" },
      });

      expect(expired.json()).toEqual({ state: "session_expired" });
      expect(String(expired.headers["set-cookie"])).toContain("Max-Age=0");
      expect(write.statusCode).toBe(401);
      expect(write.json().error.message).toMatch(/expired/);
    });

    it("signs out by revoking the session", async () => {
      const { cookie } = await signIn(app, "dan");
      const out = await app.inject({
        method: "DELETE",
        url: "/api/v1/session",
        headers: { cookie, origin: SAME_ORIGIN },
      });
      expect(out.statusCode).toBe(204);
      expect(String(out.headers["set-cookie"])).toContain("Max-Age=0");
      expect((await session(cookie)).json()).toEqual({ state: "anonymous" });
    });

    it("refuses sign-in for a suspended account and ends its sessions", async () => {
      const { cookie, userId } = await signIn(app, "eve");
      await db.pool.query("UPDATE users SET status = 'suspended' WHERE id = $1", [userId]);

      const retry = await app.inject({
        method: "POST",
        url: "/api/dev/signin",
        payload: { code: "code-eve", redirectUri: "http://localhost/cb" },
      });

      expect(retry.statusCode).toBe(403);
      expect((await session(cookie)).json()).toEqual({ state: "anonymous" });
    });
  });

  describe("cookie writes need an allowed origin", () => {
    let cookie: string;
    beforeAll(async () => {
      ({ cookie } = await signIn(app, "finn"));
    });

    const patch = (headers: Record<string, string>) =>
      app.inject({
        method: "PATCH",
        url: "/api/v1/session/preferences",
        headers: { cookie, ...headers },
        payload: { idempotencyKey: randomUUID(), show3dDice: false },
      });

    it.each([
      ["allows the same origin", { origin: SAME_ORIGIN }, 200],
      ["allows a configured origin", { origin: "https://editor.example.com" }, 200],
      ["allows no Origin with Sec-Fetch-Site: same-origin", { "sec-fetch-site": "same-origin" }, 200],
      ["refuses no Origin at all", {}, 403],
      ["refuses another site", { origin: "https://evil.example" }, 403],
      ["refuses an origin with a path", { origin: `${SAME_ORIGIN}/x` }, 403],
      ["refuses the null origin", { origin: "null" }, 403],
    ])("%s", async (_label, headers, status) => {
      expect((await patch(headers)).statusCode).toBe(status);
    });

    it("lets reads through without an Origin", async () => {
      expect((await session(cookie)).statusCode).toBe(200);
    });
  });

  describe("preferences", () => {
    it("changes only the named fields and replays a retried request", async () => {
      const { cookie } = await signIn(app, "gil");
      const key = randomUUID();
      const send = (payload: object) =>
        app.inject({
          method: "PATCH",
          url: "/api/v1/session/preferences",
          headers: { cookie, origin: SAME_ORIGIN },
          payload,
        });

      const first = await send({ idempotencyKey: key, theme: "dark", diceColor: "#112233" });
      const retry = await send({ idempotencyKey: key, theme: "dark", diceColor: "#112233" });

      expect(first.json()).toEqual({ theme: "dark", show3dDice: true, diceColor: "#112233" });
      expect(retry.json()).toEqual(first.json());
      expect(retry.headers["idempotent-replay"]).toBe("true");
      expect((await session(cookie)).json().preferences).toEqual(first.json());
    });

    it.each([
      ["an unknown field", { font: "big" }],
      ["a malformed color", { diceColor: "blue" }],
      ["a string for a boolean", { show3dDice: "false" }],
      ["no idempotency key", null],
    ])("rejects %s", async (_label, fields) => {
      const { cookie } = await signIn(app, "hal");
      const payload = fields === null ? { theme: "dark" } : { idempotencyKey: randomUUID(), ...fields };
      const response = await app.inject({
        method: "PATCH",
        url: "/api/v1/session/preferences",
        headers: { cookie, origin: SAME_ORIGIN },
        payload,
      });
      expect(response.statusCode).toBe(400);
    });
  });

  describe("personal access tokens", () => {
    it("issues a token that authenticates with exactly its scopes", async () => {
      const { cookie, userId } = await signIn(app, "ivy");
      const token = await issueToken(app, cookie, ["characters:write"]);

      const view = await app.inject({
        method: "GET",
        url: "/api/v1/session",
        headers: { authorization: `Bearer ${token}` },
      });

      expect(token).toMatch(/^sr_pat_[\w-]{43}$/);
      expect(view.json()).toMatchObject({
        state: "authenticated",
        via: "token",
        scopes: ["characters:write"],
      });
      expect(view.json().user.id).toBe(userId);
    });

    it("lists and revokes tokens; a revoked token no longer authenticates", async () => {
      const { cookie } = await signIn(app, "jo");
      const token = await issueToken(app, cookie, ["systems:read"]);
      const list = await app.inject({ method: "GET", url: "/api/v1/personal-tokens", headers: { cookie } });
      const [listed] = list.json().tokens;
      expect(listed).toMatchObject({ label: "test", scopes: ["systems:read"] });
      expect(JSON.stringify(list.json())).not.toContain(token);

      const revoke = await app.inject({
        method: "DELETE",
        url: `/api/v1/personal-tokens/${listed.id}`,
        headers: { cookie, origin: SAME_ORIGIN },
      });
      const after = await app.inject({
        method: "GET",
        url: "/api/v1/session",
        headers: { authorization: `Bearer ${token}` },
      });

      expect(revoke.statusCode).toBe(204);
      expect(after.statusCode).toBe(401);
      expect(after.json().error.code).toBe("unauthenticated");
    });

    it("does not let a token manage tokens or change preferences", async () => {
      const { cookie } = await signIn(app, "kim");
      const token = await issueToken(app, cookie, ["characters:write"]);
      const bearer = { authorization: `Bearer ${token}` };

      const list = await app.inject({ method: "GET", url: "/api/v1/personal-tokens", headers: bearer });
      const issue = await app.inject({
        method: "POST",
        url: "/api/v1/personal-tokens",
        headers: bearer,
        payload: { label: "x", scopes: ["systems:read"], expiresInDays: 1 },
      });
      const prefs = await app.inject({
        method: "PATCH",
        url: "/api/v1/session/preferences",
        headers: bearer,
        payload: { idempotencyKey: randomUUID(), theme: "dark" },
      });

      expect([list.statusCode, issue.statusCode, prefs.statusCode]).toEqual([403, 403, 403]);
    });

    it("ignores the cookie when a bearer token is sent, and refuses a malformed bearer", async () => {
      const { cookie } = await signIn(app, "lee");
      const response = await app.inject({
        method: "GET",
        url: "/api/v1/session",
        headers: { cookie, authorization: "Bearer not-a-token" },
      });
      const basic = await app.inject({
        method: "GET",
        url: "/api/v1/session",
        headers: { authorization: "Basic eA==" },
      });
      expect(response.statusCode).toBe(401);
      expect(basic.statusCode).toBe(401);
    });

    it("caps active tokens and validates the request", async () => {
      const { cookie, userId } = await signIn(app, "max");
      await db.pool.query(
        `INSERT INTO personal_access_tokens (user_id, token_hash, label, scopes, expires_at)
         SELECT $1, md5(g::text) || md5(g::text), 'filler', ARRAY['systems:read'], now() + interval '1 day'
         FROM generate_series(1, 20) g`,
        [userId],
      );
      const issue = (payload: object) =>
        app.inject({
          method: "POST",
          url: "/api/v1/personal-tokens",
          headers: { cookie, origin: SAME_ORIGIN },
          payload,
        });

      const capped = await issue({ label: "one more", scopes: ["systems:read"], expiresInDays: 1 });
      const tooLong = await issue({ label: "x", scopes: ["systems:read"], expiresInDays: 91 });
      const unknownScope = await issue({ label: "x", scopes: ["admin"], expiresInDays: 1 });
      const blankLabel = await issue({ label: "   ", scopes: ["systems:read"], expiresInDays: 1 });

      expect(capped.statusCode).toBe(409);
      expect([tooLong.statusCode, unknownScope.statusCode, blankLabel.statusCode]).toEqual([400, 400, 400]);
    });

    it("answers not_found for another user's token", async () => {
      const owner = await signIn(app, "ned");
      const other = await signIn(app, "ola");
      await issueToken(app, owner.cookie, ["systems:read"]);
      const [token] = (
        await app.inject({ method: "GET", url: "/api/v1/personal-tokens", headers: { cookie: owner.cookie } })
      ).json().tokens;

      const response = await app.inject({
        method: "DELETE",
        url: `/api/v1/personal-tokens/${token.id}`,
        headers: { cookie: other.cookie, origin: SAME_ORIGIN },
      });

      expect(response.statusCode).toBe(404);
    });
  });

  it("neither issues nor accepts tokens when they are turned off", async () => {
    const { cookie } = await signIn(app, "quin");
    const token = await issueToken(app, cookie, ["systems:read"]);
    const off = await buildTestApi(db.pool, { auth: { personalTokens: false } });
    try {
      const issue = await off.app.inject({
        method: "POST",
        url: "/api/v1/personal-tokens",
        headers: { cookie, origin: SAME_ORIGIN },
        payload: { label: "x", scopes: ["systems:read"], expiresInDays: 1 },
      });
      const list = await off.app.inject({
        method: "GET",
        url: "/api/v1/personal-tokens",
        headers: { cookie },
      });
      const use = await off.app.inject({
        method: "GET",
        url: "/api/v1/session",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(issue.statusCode).toBe(403);
      expect(list.json()).toEqual({ enabled: false, tokens: [] });
      expect(use.statusCode).toBe(401);
    } finally {
      await off.app.close();
    }
  });

  it("serves no development sign-in when it is locked", async () => {
    const locked = await buildTestApi(db.pool, { auth: { mode: "locked" } });
    try {
      const response = await locked.app.inject({
        method: "POST",
        url: "/api/dev/signin",
        payload: { code: "code-ada", redirectUri: "http://localhost/cb" },
      });
      expect(response.statusCode).toBe(404);
    } finally {
      await locked.app.close();
    }
  });

  it("answers 503 and keeps the cookie when the session cannot be checked", async () => {
    const { cookie } = await signIn(app, "pia");
    const real = await buildTestApi(db.pool);
    const failing = await buildTestApi(db.pool, {
      identity: {
        ...real.identity,
        resolveSession: async () => {
          throw new Error("connection refused");
        },
      },
    });
    try {
      const response = await failing.app.inject({
        method: "GET",
        url: "/api/v1/session",
        headers: { cookie },
      });
      expect(response.statusCode).toBe(503);
      expect(response.headers["retry-after"]).toBe("2");
      expect(response.headers["set-cookie"]).toBeUndefined();
    } finally {
      await failing.app.close();
      await real.app.close();
    }
  });
});
