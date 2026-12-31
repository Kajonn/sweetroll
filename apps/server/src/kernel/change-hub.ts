import type { ErrorReporter } from "@sweetroll/rules";
import pg from "pg";
import { type Announcement, CHANGE_CHANNEL, type Topic } from "./changes.ts";

// Hears what every process announces, over one connection that is only for
// listening, and passes it on to the streams that are open in this process.

export type Listener = {
  /** Called in the order in which the commands committed. */
  hear(announcement: Announcement): void;
  /** The connection broke: something may be missed from now on. The listener is forgotten. */
  lost(): void;
};

export type ChangeHub = {
  /** Undefined while the hub is not listening. Returns the function that ends it. */
  listen(topics: readonly Topic[], listener: Listener): (() => void) | undefined;
  close(): Promise<void>;
};

export type ChangeHubOptions = {
  readonly databaseUrl: string;
  readonly reportError: ErrorReporter;
  /** The first wait before connecting again; it doubles with every attempt. */
  readonly retryMs?: number;
  /** How often the connection is asked whether it still works. */
  readonly probeMs?: number;
};

const MAX_RETRY_MS = 30_000;

/** Starts to listen. Resolves when the first attempt to connect is over, whether it worked or not. */
export async function startChangeHub(options: ChangeHubOptions): Promise<ChangeHub> {
  const { databaseUrl, reportError, retryMs = 1_000, probeMs = 15_000 } = options;
  const topics = new Map<Topic, Set<Listener>>();
  let client: pg.Client | undefined;
  let timer: NodeJS.Timeout | undefined;
  let attempts = 0;
  let closed = false;

  function pass(message: string | undefined): void {
    const announcement = JSON.parse(message ?? "") as Announcement;
    for (const listener of [...(topics.get(announcement.topic) ?? [])]) listener.hear(announcement);
  }

  /** Forgets a connection that broke, or that never came about, and tries again later. */
  function lose(broken: pg.Client, error: unknown): void {
    if (closed || (client !== undefined && client !== broken)) return;
    const wasListening = client === broken;
    client = undefined;
    clearTimeout(timer);
    broken.removeAllListeners();
    broken.on("error", () => {});
    void broken.end().catch(() => {});
    reportError(error, { operation: "changes.listen" });
    if (wasListening) {
      const listeners = new Set([...topics.values()].flatMap((set) => [...set]));
      topics.clear();
      for (const listener of listeners) listener.lost();
    }
    const wait = Math.min(retryMs * 2 ** attempts, MAX_RETRY_MS) * (0.5 + Math.random() / 2);
    attempts += 1;
    timer = setTimeout(() => void connect(), wait);
  }

  async function connect(): Promise<void> {
    const next = new pg.Client({
      connectionString: databaseUrl,
      application_name: "sweetroll changes",
      connectionTimeoutMillis: 5_000,
      query_timeout: 5_000,
      keepAlive: true,
    });
    next.on("error", (error) => lose(next, error));
    next.on("end", () => lose(next, new Error("The listening connection ended.")));
    next.on("notification", ({ payload }) => {
      try {
        pass(payload);
      } catch (error) {
        reportError(error, { operation: "changes.pass" });
      }
    });
    try {
      await next.connect();
      await next.query(`LISTEN ${CHANGE_CHANNEL}`);
    } catch (error) {
      lose(next, error);
      return;
    }
    if (closed) {
      await next.end();
      return;
    }
    client = next;
    attempts = 0;
    probe(next);
  }

  /** A connection that a network dropped silently would otherwise look as if nothing changed. */
  function probe(live: pg.Client): void {
    timer = setTimeout(() => {
      live.query("SELECT 1").then(
        () => client === live && probe(live),
        (error: unknown) => lose(live, error),
      );
    }, probeMs);
  }

  await connect();
  return {
    listen(wanted, listener) {
      if (client === undefined) return undefined;
      for (const topic of wanted) topics.set(topic, (topics.get(topic) ?? new Set()).add(listener));
      return () => {
        for (const topic of wanted) {
          const listeners = topics.get(topic);
          listeners?.delete(listener);
          if (listeners?.size === 0) topics.delete(topic);
        }
      };
    },
    async close() {
      closed = true;
      clearTimeout(timer);
      const last = client;
      client = undefined;
      await last?.end();
    },
  };
}
