import type { Change } from "@sweetroll/contracts";
import type { TableEvent } from "./rolls.ts";

// Which of the things that happened are news. The stream tells of each as it
// happens; what a read finds after a pause is history.

export type News = {
  onChange(change: Change): void;
  /** What of a read just happened, the oldest first. Each is told once. */
  take(events: readonly TableEvent[]): TableEvent[];
};

/** More than this cannot be waiting for a read. */
const MOST = 100;

export function createNews(): News {
  const told = new Set<string>();
  const seen = new Set<string>();
  return {
    onChange({ type, id }) {
      if (type !== "roll" && type !== "content") return;
      told.add(id);
      if (told.size > MOST) told.clear();
    },
    take(events) {
      const news = events.filter(({ eventId, sourceRollId, sourceContentId }) => {
        const about = sourceRollId ?? sourceContentId;
        return about !== null && told.has(about) && !seen.has(eventId);
      });
      // A note can change again; a roll happens once.
      const latest = new Map(
        news.reverse().map((event) => [event.sourceRollId ?? event.sourceContentId, event]),
      );
      for (const { eventId } of events) seen.add(eventId);
      for (const about of latest.keys()) if (about !== null) told.delete(about);
      return [...latest.values()];
    },
  };
}
