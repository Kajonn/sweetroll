/** What a run of the load took, by kind of request. */
export type Kind = "read" | "write" | "roll";
export type Timings = Record<Kind, number[]>;

/** The product spec's targets at the server, in milliseconds. */
export const P95_TARGETS: Record<Kind, number> = { read: 300, write: 300, roll: 500 };

/** The value that `share` of the times do not exceed. */
export function percentile(times: readonly number[], share: number): number {
  const sorted = [...times].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? Number.NaN;
}

export type Summary = Record<Kind, { count: number; p50: number; p95: number; max: number }>;

export function summarize(timings: Timings): Summary {
  const one = (times: readonly number[]) => ({
    count: times.length,
    p50: percentile(times, 0.5),
    p95: percentile(times, 0.95),
    max: percentile(times, 1),
  });
  return { read: one(timings.read), write: one(timings.write), roll: one(timings.roll) };
}

/** The kinds of request that take longer than they may. */
export const overTarget = (summary: Summary, targets: Record<Kind, number>): Kind[] =>
  (Object.keys(targets) as Kind[]).filter((kind) => !(summary[kind].p95 <= targets[kind]));

/** Runs the jobs, at most `limit` at a time. */
export async function runLimited(jobs: readonly (() => Promise<void>)[], limit: number): Promise<void> {
  const waiting = jobs.values();
  await Promise.all(
    Array.from({ length: limit }, async () => {
      for (const job of waiting) await job();
    }),
  );
}
