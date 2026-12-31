import { setTimeout } from "node:timers/promises";

/**
 * Waits when the minute is about to end. Every request budget is new when a
 * minute begins, so a test that spends one must not run across that.
 */
export async function withinOneMinute(): Promise<void> {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 5_000) await setTimeout(left);
}
