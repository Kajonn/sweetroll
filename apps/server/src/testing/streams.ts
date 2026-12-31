import type { AddressInfo } from "node:net";
import type { FastifyInstance } from "fastify";

// Follows an event stream of a server that listens on a port, as a browser does.

export type StreamEvent<Data = unknown> = { readonly event: string; readonly data: Data };

export type Following = {
  readonly status: number;
  readonly headers: Headers;
  /** The body of a refusal. */
  readonly refusal: { error?: { code: string } } | undefined;
  /** What arrived so far, without the signs of life. */
  readonly events: StreamEvent[];
  readonly beats: () => number;
  /** Whether the server ended the stream. */
  readonly ended: () => boolean;
  close(): void;
};

/** Makes the server listen, and returns the address of its API. */
export async function serve(app: FastifyInstance): Promise<string> {
  await app.listen({ host: "127.0.0.1", port: 0 });
  return `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/api/v1`;
}

export async function follow(url: string, headers: Record<string, string>): Promise<Following> {
  const abort = new AbortController();
  const response = await fetch(url, { headers, signal: abort.signal });
  const events: StreamEvent[] = [];
  let beats = 0;
  let ended = false;
  const streaming = response.headers.get("content-type")?.startsWith("text/event-stream") ?? false;
  const refusal = streaming ? undefined : ((await response.json()) as Following["refusal"]);

  async function read(): Promise<void> {
    const decoder = new TextDecoder();
    let text = "";
    for await (const chunk of response.body ?? []) {
      text += decoder.decode(chunk as Uint8Array, { stream: true });
      const blocks = text.split("\n\n");
      text = blocks.pop() ?? "";
      for (const block of blocks) {
        const event = /^event: (.*)$/m.exec(block)?.[1];
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (event === undefined || data === undefined) beats += 1;
        else events.push({ event, data: JSON.parse(data) as unknown });
      }
    }
    ended = true;
  }
  if (streaming) read().catch(() => {});

  return {
    status: response.status,
    headers: response.headers,
    refusal,
    events,
    beats: () => beats,
    ended: () => ended,
    close: () => abort.abort(),
  };
}
