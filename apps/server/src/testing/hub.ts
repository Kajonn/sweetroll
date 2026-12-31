import type { ChangeHub, Listener } from "../kernel/change-hub.ts";
import type { Announcement, Topic } from "../kernel/changes.ts";

/** A hub that passes on what the test tells it to. */
export function testHub() {
  const listeners = new Map<Listener, readonly Topic[]>();
  const hub: ChangeHub = {
    listen(topics, listener) {
      listeners.set(listener, topics);
      return () => listeners.delete(listener);
    },
    close: async () => {},
  };
  return {
    hub,
    topics: () => [...listeners.values()].flat(),
    tell(change: Pick<Announcement, "id"> & Partial<Announcement>) {
      const full: Announcement = { topic: "campaign:c", type: "content", to: "everyone", ...change };
      for (const [listener, topics] of listeners) if (topics.includes(full.topic)) listener.hear(full);
    },
    lose() {
      for (const listener of [...listeners.keys()]) listener.lost();
    },
  };
}
