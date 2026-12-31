import type { ErrorReporter } from "@sweetroll/rules";
import { type Announcement, isIn, type Topic } from "../kernel/changes.ts";
import { HttpError } from "./errors.ts";
import type { EventBody } from "./event-body.ts";
import { type Holder, type Streams, unavailable } from "./streams.ts";

// A stream of changes: what a person may hear of a campaign or a character.
// It says `ready` whenever they may have missed something, and they then read
// again what they show.

/** What a person may hear now. */
export type Hearing = {
  readonly userId: string;
  readonly gm: boolean;
  /** Everything that can change what they may hear, or that they are to hear of. */
  readonly topics: readonly Topic[];
  /** Whether a change belongs on this stream, for who is in its audience. */
  readonly wants: (change: Announcement) => boolean;
};

const sameTopics = (a: readonly Topic[], b: readonly Topic[]) => a.join() === b.join();

/**
 * Opens a stream. `find` reads what the person may hear; it is asked after the
 * stream listens to `first`, and again whenever someone's access changes.
 */
export async function openChangeStream(
  streams: Streams,
  holder: Holder,
  first: Topic,
  find: () => Promise<Hearing | undefined>,
  reportError: ErrorReporter,
): Promise<EventBody> {
  let hearing: Hearing | undefined;
  let topics: readonly Topic[] = [first];
  let checking = true;
  /** Someone's access changed while it was being read. */
  let stale = false;
  /** Something was not passed on, and `ready` has to make up for it. */
  let missed = false;

  const stream = streams.open(holder, ({ body, end }) => {
    function send(event: "ready" | "change", data: object): void {
      missed = !body.send(event, data);
    }
    const begin = () => {
      if (missed && !checking) send("ready", {});
    };
    function pass(change: Announcement): void {
      if (missed || hearing === undefined || !isIn(change.to, hearing) || !hearing.wants(change)) return;
      const { type, id, revision = null, characterId } = change;
      send("change", { type, id, revision, ...(characterId !== undefined && { characterId }) });
    }
    /** Nothing is passed on until it is clear who listens. */
    async function check(change: Announcement): Promise<void> {
      checking = true;
      const before = hearing;
      const after = await settle();
      checking = false;
      if (after === undefined || before?.gm !== after.gm) end();
      else if (missed) begin();
      else pass(change);
    }
    return {
      begin,
      hear(change) {
        if (checking) {
          missed = true;
          stale ||= change.access === true;
        } else if (change.access === true) {
          check(change).catch((error: unknown) => {
            reportError(error, { operation: "streams.check" });
            end();
          });
        } else {
          pass(change);
        }
      },
    };
  });

  /** Reads what the person may hear until it holds for what the stream listens to. */
  async function settle(): Promise<Hearing | undefined> {
    for (;;) {
      stale = false;
      hearing = await find();
      if (hearing === undefined) return undefined;
      if (stale) continue;
      if (sameTopics(hearing.topics, topics)) return hearing;
      topics = hearing.topics;
      if (!stream.listen(topics)) throw unavailable();
    }
  }

  try {
    if (!stream.listen(topics)) throw unavailable();
    if ((await settle()) === undefined) throw new HttpError("not_found", "Not found.");
  } catch (error) {
    stream.end();
    throw error;
  }
  checking = false;
  missed = !stream.body.send("ready", {});
  return stream.body;
}
