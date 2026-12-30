import type { ErrorReporter } from "@sweetroll/rules";
import { type Shown, shownJson } from "../features/displays/shown.ts";
import type { Announcement } from "../kernel/changes.ts";
import type { EventBody } from "./event-body.ts";
import { type Streams, unavailable } from "./streams.ts";

// The stream of a display: the whole scene as players may see it, now and
// after every change. A display that is behind gets only the latest.

/** A page that is loaded again opens its new stream before the old one is gone. */
const STREAMS_PER_DISPLAY = 2;

/**
 * Opens a stream. `find` reads what the display may see; it is asked after the
 * stream listens, and again whenever the scene or the display changed.
 */
export async function openDisplayStream(
  streams: Streams,
  { displayId, campaignId, sceneId }: Shown,
  find: () => Promise<Shown | undefined>,
  reportError: ErrorReporter,
): Promise<EventBody> {
  let latest: Shown | undefined;
  let sent = 0;
  let reading = false;
  let changed = false;

  const concerns = ({ type, id }: Announcement) =>
    (type === "scene" && id === sceneId) || (type === "display" && id === displayId);

  const stream = streams.open({ key: `display:${displayId}`, limit: STREAMS_PER_DISPLAY }, ({ end }) => ({
    begin: pass,
    hear(change) {
      if (!concerns(change)) return;
      read().catch((error: unknown) => {
        reportError(error, { operation: "streams.display" });
        end();
      });
    },
  }));

  /** Does nothing while the display is behind; it is called again when it has caught up. */
  function pass(): void {
    if (latest !== undefined && latest.revision > sent && stream.body.send("scene", shownJson(latest))) {
      sent = latest.revision;
    }
  }

  /** What changes during a read is read once after it, however much it was. */
  async function read(): Promise<void> {
    changed = true;
    if (reading) return;
    reading = true;
    while (changed) {
      changed = false;
      latest = await find();
    }
    reading = false;
    if (latest !== undefined) return pass();
    stream.body.send("revoked", {});
    stream.end();
  }

  try {
    if (!stream.listen([`campaign:${campaignId}`])) throw unavailable();
    await read();
  } catch (error) {
    stream.end();
    throw error;
  }
  return stream.body;
}
