import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import sharp from "sharp";
import { expect, it, vi } from "vitest";

import type { PersonalTokenScope } from "../../../src/identity/personal-tokens.js";
import { d20Document } from "../../../src/systems/implementation/package/fixtures/index.js";
import { createSceneEventHub } from "../../../src/campaigns/scene-events.js";
import { buildI6Harness, type I6Harness } from "../i6-app.js";
import { type EventStream, readEvents } from "./event-stream.js";

type TestUser = "ada" | "bob" | "cara" | "dan" | "eve" | "finn";
type Write = "POST" | "PUT" | "PATCH" | "DELETE";
type Method = Write | "GET";
export type WriteRequest = `${Write} /${string}`;
type RequestLine = WriteRequest | `GET /${string}`;

/** Which application a run talks to: the current app or the rewrite in `next/`. */
export type Target = "old" | "next";

/**
 * Without `SWEETROLL_SCENARIO_BASE_URL` each scenario builds the current app
 * in-process on a fresh schema. With it, every request goes over HTTP to that
 * server, people sign in and get tokens over HTTP, and each scenario signs in
 * fresh people so runs on a shared server do not see each other's data.
 */
const baseUrl = process.env.SWEETROLL_SCENARIO_BASE_URL?.replace(/\/$/, "") || undefined;
export const target: Target = process.env.SWEETROLL_SCENARIO_TARGET === "next" ? "next" : "old";
/** An answer that the two apps give differently on purpose; the decision that says why stands next to its use. */
export const either = <T>(old: T, next: T): T => (target === "next" ? next : old);
/**
 * What a member gets who sees a thing and may not do this to it. The current
 * app often answers as if the thing did not exist (decision W28).
 */
export const roleDenied = either(404, 403);
const paths = {
  signIn: process.env.SWEETROLL_SCENARIO_SIGNIN_PATH ?? (target === "next" ? "/api/dev/signin" : "/dev/signin"),
  tokens:
    process.env.SWEETROLL_SCENARIO_TOKENS_PATH ?? (target === "next" ? "/api/v1/personal-tokens" : "/me/personal-tokens"),
  api: process.env.SWEETROLL_SCENARIO_API_PREFIX ?? "/api/v1",
  /** Where a browser session and a paired display send their requests. The current app keeps those routes out of the public API. */
  browser: target === "next" ? "/api/v1" : "",
  /** Optional: a POST here resets rate limits between phases on a shared server. */
  reset: process.env.SWEETROLL_SCENARIO_RESET_PATH,
};

type Reply = { statusCode: number; setCookies: string[]; contentType: string; bytes: Buffer; json<T>(): T };

/** A refusal, whichever app sent it: the rewrite puts what the current app adds to `error` into `error.details`. */
export type Refusal = {
  code: string; message: string; latestRevision?: number;
  diagnostics: Array<{ code: string; path: string; message: string }>;
};
type Send = (method: Method, url: string, headers: Record<string, string>, payload?: object) => Promise<Reply>;

function inProcess(harness: I6Harness): Send {
  return async (method, url, headers, payload) => {
    const response = await harness.app.inject({
      method, url, headers: { host: "localhost", ...headers }, ...(payload === undefined ? {} : { payload }),
    });
    const header = response.headers["set-cookie"];
    return {
      statusCode: response.statusCode,
      setCookies: header === undefined ? [] : Array.isArray(header) ? header : [String(header)],
      contentType: String(response.headers["content-type"] ?? ""),
      bytes: response.rawPayload,
      json: <T>() => response.json<T>(),
    };
  };
}

/**
 * Every scenario comes from an address of its own, as different tables do, so
 * that they do not share the limits for one address. The server believes it
 * only when `TRUSTED_PROXY_CIDRS` lists the machine that runs the scenarios.
 */
function overHttp(base: string): { send: Send; openStream: OpenStream } {
  const client = { "x-forwarded-for": `10.${[...randomBytes(3)].join(".")}` };
  const openStream: OpenStream = (url, headers) => readEvents(`${base}${url}`, { ...client, ...headers });
  const send: Send = async (method, url, headers, payload) => {
    const response = await fetch(`${base}${url}`, {
      method,
      headers: { ...client, ...headers, ...(payload === undefined ? {} : { "content-type": "application/json" }) },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    const bytes = Buffer.from(await response.arrayBuffer());
    return {
      statusCode: response.status, setCookies: response.headers.getSetCookie(),
      contentType: response.headers.get("content-type") ?? "", bytes,
      json: <T>() => JSON.parse(bytes.toString("utf8")) as T,
    };
  };
  return { send, openStream };
}

type OpenStream = (url: string, headers: Record<string, string>) => ReturnType<typeof readEvents>;
type Setup = { send: Send; openStream: OpenStream; origin: string; codeSuffix: string; resetRateLimits(): Promise<void> };

function scenarioContext(setup: Setup) {
  const timeline: string[] = [];
  const streams: EventStream[] = [];
  const started = performance.now();
  let currentPhase = "Setup";
  const { send } = setup;

  /** Someone who sends requests with these headers, below this prefix. */
  function client(name: string, prefix: string, headers: Record<string, string>) {
    async function traced<T>(line: string, run: () => Promise<{ status: number; result: T }>, expected: number): Promise<T> {
      const at = performance.now();
      const index = timeline.length;
      const label = `${currentPhase} | ${name} | ${line.split("?")[0]}`;
      const entry = `#${index + 1} +${Math.round(at - started)}ms ${label}`;
      timeline.push(`${entry} → pending`);
      const { status, result } = await run();
      timeline[index] = `${entry} → ${status} in ${Math.round(performance.now() - at)}ms`;
      expect(status, label).toBe(expected);
      return result;
    }

    const request = (line: RequestLine, expected: number, payload?: object) => traced(line, async () => {
      const method = line.slice(0, line.indexOf(" ")) as Method;
      const reply = await send(method, `${prefix}${line.slice(method.length + 1)}`, headers, payload);
      return { status: reply.statusCode, result: reply };
    }, expected);

    async function json<T = unknown>(line: RequestLine, payload?: object, expected = 200): Promise<T> {
      return (await request(line, expected, payload)).json<T>();
    }

    return {
      name, json,
      command<T = unknown>(line: WriteRequest, payload: object, expected = 200): Promise<T> {
        return json<T>(line, { idempotencyKey: randomUUID(), ...payload }, expected);
      },
      async status(line: RequestLine, expected: number, payload?: object): Promise<void> {
        await request(line, expected, payload);
      },
      async refused(line: RequestLine, expected: number, payload?: object): Promise<Refusal> {
        const { error } = (await request(line, expected, payload)).json<{ error: Refusal & { details?: Partial<Refusal> } }>();
        return { ...error, diagnostics: [], ...(error.diagnostics ? { diagnostics: error.diagnostics } : {}), ...error.details };
      },
      async download(line: `GET /${string}`): Promise<{ contentType: string; bytes: Buffer }> {
        const { contentType, bytes } = await request(line, 200);
        return { contentType, bytes };
      },
      /** Opens a stream of events. It is closed when the scenario ends. */
      async events(path: `/${string}`): Promise<EventStream> {
        const stream = await traced(`GET ${path}`, async () => {
          const { status, stream } = await setup.openStream(`${prefix}${path}`, headers);
          streams.push(stream);
          return { status, result: stream };
        }, 200);
        return stream;
      },
    };
  }

  async function actor(name: TestUser, scopes: readonly PersonalTokenScope[]) {
    const signIn = await send("POST", paths.signIn, {}, {
      code: `code-${name}${setup.codeSuffix}`, redirectUri: `${setup.origin}/cb`,
    });
    expect(signIn.statusCode, `Sign in as ${name}`).toBe(200);
    const { userId: actorId } = signIn.json<{ userId: string }>();
    const cookie = signIn.setCookies[0]?.split(";")[0] ?? "";
    const issued = await send("POST", paths.tokens, { cookie, origin: setup.origin }, {
      label: `${name} scenario`, scopes, expiresInDays: 1,
    });
    expect(issued.statusCode, `Issue token for ${name}`).toBe(201);
    const { token } = issued.json<{ token: string }>();

    return {
      actorId,
      ...client(name, paths.api, { authorization: `Bearer ${token}` }),
      /** The same person in a browser, signed in with a session. */
      browser: client(`${name} in a browser`, paths.browser, { cookie, origin: setup.origin }),
    };
  }

  /** A paired screen, or one that is not paired yet. It has no account. */
  const display = (secret?: string) =>
    client("display", paths.browser, secret === undefined ? {} : { "x-display-secret": secret });

  return {
    timeline,
    actor,
    closeStreams: () => { for (const stream of streams) stream.close(); },
    context: (versionId: string) => ({
      actor,
      display,
      versionId,
      async phase(name: string, { resetRateLimits = false } = {}): Promise<void> {
        if (resetRateLimits) await setup.resetRateLimits();
        currentPhase = name;
      },
      async png(color: string): Promise<string> {
        const bytes = await sharp({ create: { width: 48, height: 32, channels: 3, background: color } }).png().toBuffer();
        return bytes.toString("base64");
      },
    }),
  };
}

/** Publishes the d20 fixture as ada over the API, as the in-process harness does directly. */
async function publishFixture(actor: ReturnType<typeof scenarioContext>["actor"]): Promise<string> {
  const ada = await actor("ada", ["systems:write"]);
  const created = await ada.command<{ system: { systemId: string }; draft: { revision: number } }>(
    "POST /systems", { name: "GM d20" }, 201,
  );
  const systemId = created.system.systemId;
  const saved = await ada.json<{ draft: { revision: number } }>(`PUT /systems/${systemId}/draft`, {
    expectedRevision: created.draft.revision, document: d20Document,
  });
  const { versionId } = await ada.command<{ versionId: string }>(`POST /systems/${systemId}/publish`, {
    expectedRevision: saved.draft.revision, semanticVersion: "1.0.0", releaseNotes: "",
  }, 201);
  return versionId;
}

type ScenarioContext = ReturnType<ReturnType<typeof scenarioContext>["context"]>;
export type ScenarioActor = Awaited<ReturnType<ScenarioContext["actor"]>>;

export type ScenarioOptions = {
  timeoutMs?: number;
  /** The applications this scenario runs against; the rewrite joins as features land. */
  targets?: readonly Target[];
  /** False when the scenario never reads `versionId`, so no fixture is published for it. */
  usesFixture?: boolean;
};

function runnable(targets: readonly Target[]): boolean {
  if (!targets.includes(target)) return false;
  if (baseUrl !== undefined) return true;
  return target === "old" && Boolean(process.env.TEST_DATABASE_URL);
}

async function withTimeline(name: string, { timeline, closeStreams }: ReturnType<typeof scenarioContext>, play: () => Promise<void>): Promise<void> {
  const verbose = process.env.SWEETROLL_SCENARIO_TRACE === "1";
  try {
    await play();
  } catch (error) {
    if (!verbose && timeline.length > 0) console.error(`Recent requests for ${name}:\n${timeline.slice(-20).join("\n")}`);
    throw error;
  } finally {
    closeStreams();
    if (verbose) console.info(`Request timeline for ${name}:\n${timeline.join("\n")}`);
  }
}

export function scenario(
  name: string,
  play: (context: ScenarioContext) => Promise<void>,
  options: number | ScenarioOptions = {},
): void {
  const { timeoutMs = 30_000, targets = ["old"], usesFixture = true } =
    typeof options === "number" ? { timeoutMs: options } : options;
  it.skipIf(!runnable(targets))(name, { timeout: timeoutMs }, async () => {
    if (baseUrl !== undefined) {
      const base = baseUrl;
      const { send, openStream } = overHttp(base);
      const run = scenarioContext({
        send,
        openStream,
        origin: new URL(base).origin,
        codeSuffix: `-${randomBytes(4).toString("hex")}`,
        async resetRateLimits() {
          if (paths.reset === undefined) return;
          expect((await send("POST", paths.reset, {})).statusCode, "Reset rate limits").toBe(204);
        },
      });
      await withTimeline(name, run, async () => {
        const versionId = usesFixture ? await publishFixture(run.actor) : "";
        await play(run.context(versionId));
      });
      return;
    }

    const storage = await mkdtemp(join(tmpdir(), "sweetroll-scenario-"));
    let harness: I6Harness | undefined;
    const sceneEvents = createSceneEventHub({ connection: { connectionString: process.env.TEST_DATABASE_URL } });
    try {
      vi.stubEnv("SWEETROLL_MEDIA_DIR", join(storage, "media"));
      vi.stubEnv("SWEETROLL_DISPLAY_DIR", join(storage, "display"));
      await sceneEvents.start();
      harness = await buildI6Harness({ publicApi: true, starterTemplates: true, sceneEvents, physicalDiceEnabled: true });
      const { app, pool } = harness;
      let address: Promise<string> | undefined;
      const run = scenarioContext({
        send: inProcess(harness),
        // Only a real connection can stay open.
        openStream: async (url, headers) =>
          readEvents(`${await (address ??= app.listen({ host: "127.0.0.1", port: 0 }))}${url}`, headers),
        origin: "http://localhost",
        codeSuffix: "",
        async resetRateLimits() {
          await pool.query("DELETE FROM public_api_rate_limits");
        },
      });
      const versionId = harness.versionId;
      await withTimeline(name, run, () => play(run.context(versionId)));
    } finally {
      try {
        await harness?.close();
        await sceneEvents.close();
      } finally {
        vi.unstubAllEnvs();
        await rm(storage, { recursive: true, force: true });
      }
    }
  });
}
