import { describe, expect, it } from "vitest";
import { overTarget, P95_TARGETS, percentile, runLimited, summarize } from "./measure.ts";

const oneTo = (last: number) => Array.from({ length: last }, (_, index) => index + 1);

describe("load measurements", () => {
  it("takes percentiles from the sorted times", () => {
    const times = oneTo(100).reverse();
    expect([0.5, 0.95, 1].map((share) => percentile(times, share))).toEqual([50, 95, 100]);
    expect(percentile([7], 0.95)).toBe(7);
  });

  it("names the kinds that are over their target, and those without a time", () => {
    const summary = summarize({ read: [10, 20], write: [301], roll: [500] });
    expect(overTarget(summary, P95_TARGETS)).toEqual(["write"]);
    expect(overTarget(summarize({ read: [], write: [1], roll: [501] }), P95_TARGETS)).toEqual([
      "read",
      "roll",
    ]);
  });

  it("runs every job, no more than allowed at once", async () => {
    let running = 0;
    let most = 0;
    let done = 0;
    const job = async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running -= 1;
      done += 1;
    };
    await runLimited(
      oneTo(9).map(() => job),
      3,
    );
    expect([done, most]).toEqual([9, 3]);
  });
});
