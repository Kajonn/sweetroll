import { randomBytes, randomUUID } from "node:crypto";
import type { Scope } from "@sweetroll/contracts";
import { d20Document } from "@sweetroll/rules/fixtures";
import sharp from "sharp";
import { expect, inject, it } from "vitest";
import { type EventStream, readEvents } from "./event-stream.ts";

type TestUser = "ada" | "bob" | "cara" | "dan" | "eve" | "finn";
type Write = "POST" | "PUT" | "PATCH" | "DELETE";
type Method = Write | "GET";
export type WriteRequest = `${Write} /${string}`;
type RequestLine = WriteRequest | `GET /${string}`;

/** The server that every scenario talks to, and where on it the API is. */
const server = inject("server");
const API = "/api/v1";

type Reply = { statusCode: number; setCookies: string[]; contentType: string; bytes: Buffer; json<T>(): T };

export type Refusal = {
  code: string;
  message: string;
  latestRevision?: number;
  diagnostics: Array<{ code: string; path: string; message: string }>;
};
type Send = (
  method: Method,
  url: string,
  headers: Record<string, string>,
  payload?: object,
) => Promise<Reply>;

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
      headers: {
        ...client,
        ...headers,
        ...(payload === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    const bytes = Buffer.from(await response.arrayBuffer());
    return {
      statusCode: response.status,
      setCookies: response.headers.getSetCookie(),
      contentType: response.headers.get("content-type") ?? "",
      bytes,
      json: <T>() => JSON.parse(bytes.toString("utf8")) as T,
    };
  };
  return { send, openStream };
}

type OpenStream = (url: string, headers: Record<string, string>) => ReturnType<typeof readEvents>;

function scenarioContext(base: string) {
  const timeline: string[] = [];
  const streams: EventStream[] = [];
  const started = performance.now();
  let currentPhase = "Setup";
  const { origin } = new URL(base);
  const { send, openStream } = overHttp(base);
  // People of its own, so that scenarios do not see each other's data.
  const codeSuffix = `-${randomBytes(4).toString("hex")}`;

  /** Someone who sends requests with these headers. */
  function client(name: string, headers: Record<string, string>) {
    async function traced<T>(
      line: string,
      run: () => Promise<{ status: number; result: T }>,
      expected: number,
    ): Promise<T> {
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

    const request = (line: RequestLine, expected: number, payload?: object) =>
      traced(
        line,
        async () => {
          const method = line.slice(0, line.indexOf(" ")) as Method;
          const reply = await send(method, `${API}${line.slice(method.length + 1)}`, headers, payload);
          return { status: reply.statusCode, result: reply };
        },
        expected,
      );

    async function json<T = unknown>(line: RequestLine, payload?: object, expected = 200): Promise<T> {
      return (await request(line, expected, payload)).json<T>();
    }

    return {
      name,
      json,
      command<T = unknown>(line: WriteRequest, payload: object, expected = 200): Promise<T> {
        return json<T>(line, { idempotencyKey: randomUUID(), ...payload }, expected);
      },
      async status(line: RequestLine, expected: number, payload?: object): Promise<void> {
        await request(line, expected, payload);
      },
      async refused(line: RequestLine, expected: number, payload?: object): Promise<Refusal> {
        const { error } = (await request(line, expected, payload)).json<{
          error: { code: string; message: string; details?: Partial<Refusal> };
        }>();
        return { ...error, diagnostics: [], ...error.details };
      },
      async download(line: `GET /${string}`): Promise<{ contentType: string; bytes: Buffer }> {
        const { contentType, bytes } = await request(line, 200);
        return { contentType, bytes };
      },
      /** Opens a stream of events. It is closed when the scenario ends. */
      async events(path: `/${string}`): Promise<EventStream> {
        const stream = await traced(
          `GET ${path}`,
          async () => {
            const { status, stream } = await openStream(`${API}${path}`, headers);
            streams.push(stream);
            return { status, result: stream };
          },
          200,
        );
        return stream;
      },
    };
  }

  async function actor(name: TestUser, scopes: readonly Scope[]) {
    const signIn = await send(
      "POST",
      "/api/dev/signin",
      {},
      {
        code: `code-${name}${codeSuffix}`,
        redirectUri: `${origin}/cb`,
      },
    );
    expect(signIn.statusCode, `Sign in as ${name}`).toBe(200);
    const { userId: actorId } = signIn.json<{ userId: string }>();
    const cookie = signIn.setCookies[0]?.split(";")[0] ?? "";
    const issued = await send(
      "POST",
      `${API}/personal-tokens`,
      { cookie, origin },
      {
        label: `${name} scenario`,
        scopes,
        expiresInDays: 1,
      },
    );
    expect(issued.statusCode, `Issue token for ${name}`).toBe(201);
    const { token } = issued.json<{ token: string }>();

    return {
      actorId,
      ...client(name, { authorization: `Bearer ${token}` }),
      /** The same person in a browser, signed in with a session. */
      browser: client(`${name} in a browser`, { cookie, origin }),
    };
  }

  /** A paired screen, or one that is not paired yet. It has no account. */
  const display = (secret?: string) =>
    client("display", secret === undefined ? {} : { "x-display-secret": secret });

  return {
    timeline,
    actor,
    closeStreams: () => {
      for (const stream of streams) stream.close();
    },
    context: (versionId: string) => ({
      actor,
      display,
      versionId,
      async phase(name: string): Promise<void> {
        currentPhase = name;
      },
      async png(color: string): Promise<string> {
        const bytes = await sharp({ create: { width: 48, height: 32, channels: 3, background: color } })
          .png()
          .toBuffer();
        return bytes.toString("base64");
      },
    }),
  };
}

/** Publishes the d20 system as ada. */
async function publishFixture(actor: ReturnType<typeof scenarioContext>["actor"]): Promise<string> {
  const ada = await actor("ada", ["systems:write"]);
  const created = await ada.command<{ system: { systemId: string }; draft: { revision: number } }>(
    "POST /systems",
    { name: "GM d20" },
    201,
  );
  const systemId = created.system.systemId;
  const saved = await ada.json<{ draft: { revision: number } }>(`PUT /systems/${systemId}/draft`, {
    expectedRevision: created.draft.revision,
    document: d20Document,
  });
  const { versionId } = await ada.command<{ versionId: string }>(
    `POST /systems/${systemId}/publish`,
    {
      expectedRevision: saved.draft.revision,
      semanticVersion: "1.0.0",
      releaseNotes: "",
    },
    201,
  );
  return versionId;
}

type ScenarioContext = ReturnType<ReturnType<typeof scenarioContext>["context"]>;
export type ScenarioActor = Awaited<ReturnType<ScenarioContext["actor"]>>;

export type ScenarioOptions = {
  timeoutMs?: number;
  /** False when the scenario never reads `versionId`, so no fixture is published for it. */
  usesFixture?: boolean;
};

async function withTimeline(
  name: string,
  { timeline, closeStreams }: ReturnType<typeof scenarioContext>,
  play: () => Promise<void>,
): Promise<void> {
  const verbose = process.env.SWEETROLL_SCENARIO_TRACE === "1";
  try {
    await play();
  } catch (error) {
    if (!verbose && timeline.length > 0)
      console.error(`Recent requests for ${name}:\n${timeline.slice(-20).join("\n")}`);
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
  const { timeoutMs = 30_000, usesFixture = true } =
    typeof options === "number" ? { timeoutMs: options } : options;
  it.skipIf(server === undefined)(name, { timeout: timeoutMs }, async () => {
    const run = scenarioContext(server ?? "");
    await withTimeline(name, run, async () => {
      const versionId = usesFixture ? await publishFixture(run.actor) : "";
      await play(run.context(versionId));
    });
  });
}
