/** Reads server-sent events as a client does, until it stops or the server ends the stream. */
export type EventStream = {
  /** Waits for an event of this kind that fits, and forgets everything before it. */
  find<T>(event: string, fits?: (data: T) => boolean): Promise<T>;
  /** Waits until the server ends the stream. */
  ended(): Promise<void>;
  close(): void;
};

const PATIENCE_MS = 5_000;

export async function readEvents(
  url: string,
  headers: Record<string, string>,
): Promise<{ status: number; stream: EventStream }> {
  const controller = new AbortController();
  const response = await fetch(url, { headers, signal: controller.signal });
  const waiting: Array<{ event: string; data: unknown }> = [];
  let over = false;
  let wake = () => {};
  const readAll = async () => {
    let buffer = "";
    const decoder = new TextDecoder();
    const reader = response.body?.getReader();
    for (let read = await reader?.read(); read?.value !== undefined; read = await reader?.read()) {
      buffer += decoder.decode(read.value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        const field = (name: string) => new RegExp(`^${name}: (.*)$`, "m").exec(block)?.[1];
        // Lines that start with a colon only keep the connection open.
        if (field("data") !== undefined)
          waiting.push({ event: field("event") ?? "message", data: JSON.parse(field("data")!) });
      }
      wake();
    }
  };
  // An aborted read ends the stream as well; nobody waits for more by then.
  void readAll()
    .catch(() => {})
    .finally(() => {
      over = true;
      wake();
    });

  async function until(ready: () => boolean, what: string): Promise<void> {
    const deadline = performance.now() + PATIENCE_MS;
    while (!ready()) {
      const left = deadline - performance.now();
      if (left <= 0) throw new Error(`Waited ${PATIENCE_MS} ms for ${what}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  }

  return {
    status: response.status,
    stream: {
      async find<T>(event: string, fits: (data: T) => boolean = () => true): Promise<T> {
        const at = () => waiting.findIndex((entry) => entry.event === event && fits(entry.data as T));
        await until(() => at() >= 0 || over, `the event ${event}`);
        if (at() < 0) throw new Error(`The stream ended before the event ${event}`);
        return waiting.splice(0, at() + 1).at(-1)!.data as T;
      },
      ended: () => until(() => over, "the end of the stream"),
      close: () => controller.abort(),
    },
  };
}
