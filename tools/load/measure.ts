/** What a run of the load took, by kind of request. */
export type Kind = "read" | "write" | "roll";
export type Timings<K extends string = Kind> = Record<K, number[]>;

/** The product spec's targets at the server, in milliseconds. */
export const P95_TARGETS: Record<Kind, number> = { read: 300, write: 300, roll: 500 };

/** The value that `share` of the times do not exceed. */
export function percentile(times: readonly number[], share: number): number {
  const sorted = [...times].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ?? Number.NaN;
}

export type Summary<K extends string = Kind> = Record<
  K,
  { count: number; p50: number; p95: number; max: number }
>;

export function summarize<K extends string>(timings: Timings<K>): Summary<K> {
  const one = (times: readonly number[]) => ({
    count: times.length,
    p50: percentile(times, 0.5),
    p95: percentile(times, 0.95),
    max: percentile(times, 1),
  });
  const kinds = Object.entries<number[]>(timings);
  return Object.fromEntries(kinds.map(([kind, times]) => [kind, one(times)])) as Summary<K>;
}

/** The kinds that take longer than they may. */
export const overTarget = <K extends string>(summary: Summary<K>, targets: Record<K, number>): K[] =>
  (Object.keys(targets) as K[]).filter((kind) => !(summary[kind].p95 <= targets[kind]));

/** Runs the jobs, at most `limit` at a time. */
export async function runLimited(jobs: readonly (() => Promise<void>)[], limit: number): Promise<void> {
  const waiting = jobs.values();
  await Promise.all(
    Array.from({ length: limit }, async () => {
      for (const job of waiting) await job();
    }),
  );
}
