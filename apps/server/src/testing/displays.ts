import type { FastifyInstance } from "fastify";

// A display, as a screen without an account uses it.

export type TestDisplay = {
  readonly displayId: string;
  readonly headers: Record<string, string>;
  get(path: string): Promise<{ status: number; bytes: Buffer; headers: Record<string, unknown> }>;
};

export const redeem = (app: FastifyInstance, code: string, remoteAddress = "127.0.0.1") =>
  app.inject({ method: "POST", url: "/api/v1/displays/redeem", payload: { code }, remoteAddress });

/** Turns a code into a display. */
export async function pair(app: FastifyInstance, code: string, remoteAddress?: string): Promise<TestDisplay> {
  const answer = await redeem(app, code, remoteAddress);
  if (answer.statusCode !== 200) throw new Error(`pairing answered ${answer.statusCode}: ${answer.body}`);
  const { displayId, secret } = answer.json<{ displayId: string; secret: string }>();
  return displayWith(app, displayId, secret, remoteAddress);
}

export function displayWith(
  app: FastifyInstance,
  displayId: string,
  secret: string,
  remoteAddress = "127.0.0.1",
): TestDisplay {
  const headers = { "x-display-secret": secret };
  return {
    displayId,
    headers,
    async get(path) {
      const answer = await app.inject({ url: `/api/v1${path}`, headers, remoteAddress });
      return { status: answer.statusCode, bytes: answer.rawPayload, headers: answer.headers };
    },
  };
}
