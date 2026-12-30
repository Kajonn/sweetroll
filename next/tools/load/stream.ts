import { get } from "node:http";

/** Follows an event stream until it is closed. Resolves when the server has accepted it. */
export function follow(
  url: string,
  headers: Readonly<Record<string, string>>,
  hear: (event: string, data: unknown) => void,
): Promise<{ close(): void }> {
  return new Promise((resolve, reject) => {
    let closed = false;
    const fail = (why: string) => {
      const error = new Error(`${url}: ${why}`);
      if (!closed) reject(error);
      // Once the stream is accepted nobody waits for the promise any more.
      if (!closed) process.emitWarning(error);
    };
    const request = get(url, { headers, agent: false }, (response) => {
      if (response.statusCode !== 200) return fail(`answered ${response.statusCode}`);
      let text = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => {
        const blocks = (text + chunk).split("\n\n");
        text = blocks.pop() ?? "";
        for (const block of blocks) {
          const event = /^event: (.*)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (event !== undefined && data !== undefined) hear(event, JSON.parse(data));
        }
      });
      response.on("close", () => fail("ended"));
      resolve({
        close() {
          closed = true;
          request.destroy();
        },
      });
    });
    request.on("error", (error) => fail(error.message));
  });
}
