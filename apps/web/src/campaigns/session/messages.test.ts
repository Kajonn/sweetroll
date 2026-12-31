import { describe, expect, it } from "vitest";
import { createNews } from "./messages.ts";
import type { TableEvent } from "./rolls.ts";

const event = (eventId: string, about: Partial<TableEvent>) =>
  ({ eventId, sourceRollId: null, sourceContentId: null, ...about }) as TableEvent;
const roll = (id: string) => event(`event of ${id}`, { sourceRollId: id });
const idsOf = (events: TableEvent[]) => events.map(({ eventId }) => eventId);

describe("the news of a table", () => {
  it("is what the stream told of, not what was there before", () => {
    const news = createNews();
    expect(news.take([roll("r2"), roll("r1")])).toEqual([]);
    news.onChange({ type: "roll", id: "r3" } as never);
    expect(idsOf(news.take([roll("r3"), roll("r2"), roll("r1")]))).toEqual(["event of r3"]);
  });

  it("is told once, also when the list is read again", () => {
    const news = createNews();
    news.onChange({ type: "roll", id: "r1" } as never);
    expect(news.take([roll("r1")])).toHaveLength(1);
    expect(news.take([roll("r1")])).toEqual([]);
  });

  it("waits for the read that has it", () => {
    const news = createNews();
    news.onChange({ type: "roll", id: "r1" } as never);
    expect(news.take([])).toEqual([]);
    expect(news.take([roll("r1")])).toHaveLength(1);
  });

  it("comes in the order it happened, with a note once however often it changed", () => {
    const news = createNews();
    for (const id of ["n1", "r1"]) news.onChange({ type: id === "n1" ? "content" : "roll", id } as never);
    const events = [
      roll("r1"),
      event("shown", { sourceContentId: "n1" }),
      event("written", { sourceContentId: "n1" }),
    ];
    expect(idsOf(news.take(events))).toEqual(["shown", "event of r1"]);
    news.onChange({ type: "content", id: "n1" } as never);
    expect(idsOf(news.take([event("hidden", { sourceContentId: "n1" }), ...events]))).toEqual(["hidden"]);
  });

  it("does not hear of a character or a scene", () => {
    const news = createNews();
    news.onChange({ type: "character", id: "c1" } as never);
    expect(news.take([event("e", { sourceRollId: "c1" })])).toEqual([]);
  });
});
