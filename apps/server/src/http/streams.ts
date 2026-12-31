import type { ErrorReporter } from "@sweetroll/rules";
import type { ChangeHub, Listener } from "../kernel/change-hub.ts";
import type { Topic } from "../kernel/changes.ts";
import { HttpError } from "./errors.ts";
import { EventBody } from "./event-body.ts";

// The event streams that are open in this process: how many there may be, the
// sign of life they send, and when they end.

export type StreamLimits = {
  /** For one person or one display. */
  readonly perHolder: number;
  readonly total: number;
};

/** Whose stream it is. A stream ends when the sign-in it was opened with does. */
export type Holder = {
  readonly key: string;
  readonly limit: number;
  readonly credentialId?: string | undefined;
};

/** What a stream sends, and what it does with what it hears. */
export type Script = {
  /** Called once when the stream starts, and again when a client that was behind has caught up. */
  begin(): void;
  hear: Listener["hear"];
};

export type OpenStream = {
  readonly body: EventBody;
  /** Hears these topics instead of what it heard before. False when nothing can be heard now. */
  listen(topics: readonly Topic[]): boolean;
  end(): void;
};

export type StreamOptions = {
  readonly hub: ChangeHub;
  /** Which of these sign-ins still hold. */
  readonly liveCredentials: (ids: readonly string[]) => Promise<ReadonlySet<string>>;
  readonly reportError: ErrorReporter;
  readonly total?: number;
  readonly beatMs?: number;
  /** How long a client may stay behind before its stream ends. */
  readonly patienceMs?: number;
  readonly sweepMs?: number;
};

type Entry = OpenStream & { readonly holder: Holder; behindSince: number | undefined };

export type Streams = ReturnType<typeof createStreams>;

export const unavailable = () =>
  new HttpError("temporarily_unavailable", "Changes cannot be followed right now. Try again.");

export function createStreams(options: StreamOptions) {
  const { hub, reportError, total = 4_096, patienceMs = 30_000 } = options;
  const open = new Set<Entry>();

  const beat = setInterval(() => {
    const now = Date.now();
    for (const stream of [...open]) {
      if (!stream.body.full) stream.behindSince = undefined;
      else if (stream.behindSince === undefined) stream.behindSince = now;
      else if (now - stream.behindSince >= patienceMs) stream.body.destroy();
      stream.body.beat();
    }
  }, options.beatMs ?? 15_000);

  /** Ends the streams of who signed out, or whose sign-in ended, with one query for all of them. */
  async function sweep(): Promise<void> {
    const ids = [...new Set([...open].flatMap(({ holder }) => holder.credentialId ?? []))];
    if (ids.length === 0) return;
    const live = await options.liveCredentials(ids);
    for (const stream of [...open]) {
      const { credentialId } = stream.holder;
      if (credentialId !== undefined && ids.includes(credentialId) && !live.has(credentialId)) stream.end();
    }
  }
  const sweeper = setInterval(() => {
    sweep().catch((error: unknown) => reportError(error, { operation: "streams.sweep" }));
  }, options.sweepMs ?? 60_000);
  beat.unref();
  sweeper.unref();

  return {
    sweep,

    /** Takes a place for a stream. Whoever takes it has to send `body`, or end the stream. */
    open(holder: Holder, script: (stream: OpenStream) => Script): OpenStream {
      if ([...open].filter((stream) => stream.holder.key === holder.key).length >= holder.limit) {
        throw new HttpError("rate_limited", "Too many streams are open. Close one first.");
      }
      if (open.size >= total) throw unavailable();
      let forget: (() => void) | undefined;
      const body = new EventBody(() => parts.begin());
      const stream: Entry = {
        body,
        holder,
        behindSince: undefined,
        listen(topics) {
          forget?.();
          forget = hub.listen(topics, { hear: (change) => parts.hear(change), lost: () => stream.end() });
          return forget !== undefined;
        },
        end() {
          forget?.();
          forget = undefined;
          if (!open.delete(stream) || body.closed) return;
          body.finish();
          // A client that does not read would keep the connection, and the server from stopping.
          const cut = setTimeout(() => body.destroy(), patienceMs);
          body.once("close", () => clearTimeout(cut));
        },
      };
      const parts = script(stream);
      body.once("close", () => stream.end());
      open.add(stream);
      return stream;
    },

    get size(): number {
      return open.size;
    },

    /** Ends every stream, so that the server can stop. */
    close(): void {
      clearInterval(beat);
      clearInterval(sweeper);
      for (const stream of [...open]) stream.end();
    },
  };
}
