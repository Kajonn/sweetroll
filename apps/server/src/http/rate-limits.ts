import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { HttpError } from "./errors.ts";

// Request budgets per minute. Reads are counted in each process: they are
// cheap, and a runaway client is stopped without a database write per read.
// Writes are counted in PostgreSQL so every replica shares one budget.
// Requests without a principal are counted per IP address in each process.
// A display has a budget of its own, because the screens of a venue share an
// address; only what it asks for in vain is charged to the address.

export type SpecialBucket = "validate" | "publish" | "upload";
export type WriteBucket = "write" | SpecialBucket;

declare module "fastify" {
  interface FastifyContextConfig {
    /** A costly write that also spends its own, smaller budget. */
    rateBucket?: SpecialBucket;
  }
}

export type RateLimits = {
  readsPerMinute: number;
  anonymousPerMinute: number;
  displayReadsPerMinute: number;
  /** Tries to pair a display, for each IP address. */
  pairingsPerMinute: number;
  /** Wrong codes, for the whole process. A right code still works when it is spent. */
  wrongCodesPerMinute: number;
  writesPerMinute: Record<WriteBucket, number>;
};

export const DEFAULT_RATE_LIMITS: RateLimits = {
  readsPerMinute: 600,
  anonymousPerMinute: 120,
  displayReadsPerMinute: 600,
  pairingsPerMinute: 10,
  wrongCodesPerMinute: 120,
  writesPerMinute: { write: 120, validate: 12, publish: 6, upload: 30 },
};

/** Bounds memory when many distinct keys arrive within one minute. */
const MAX_TRACKED_KEYS = 50_000;

/** A fixed one-minute window per key, held in this process. */
export class MinuteCounter {
  readonly #limit: number;
  #window = -1;
  readonly #hits = new Map<string, number>();

  constructor(limit: number) {
    this.#limit = limit;
  }

  /** Whether nothing is left, without taking any. */
  isSpent(key: string, nowMs: number): boolean {
    return this.#hitsOf(key, nowMs) >= this.#limit;
  }

  #hitsOf(key: string, nowMs: number): number {
    const window = Math.floor(nowMs / 60_000);
    if (window !== this.#window) {
      this.#hits.clear();
      this.#window = window;
    }
    return this.#hits.get(key) ?? 0;
  }

  take(key: string, nowMs: number): boolean {
    const hits = this.#hitsOf(key, nowMs);
    if (hits >= this.#limit) return false;
    if (hits === 0 && this.#hits.size >= MAX_TRACKED_KEYS) {
      const oldest = this.#hits.keys().next().value;
      if (oldest !== undefined) this.#hits.delete(oldest);
    }
    this.#hits.set(key, hits + 1);
    return true;
  }
}

/**
 * Spends one unit of a user's write bucket in the current database minute.
 * Returns the window it was charged in, or `undefined` when the bucket is
 * spent. Database time keeps every replica on the same window.
 */
export async function chargeWrite(
  pool: Pool,
  userId: string,
  bucket: WriteBucket,
  limit: number,
): Promise<Date | undefined> {
  const { rows } = await pool.query<{ window_at: Date }>(
    `INSERT INTO rate_limits (user_id, bucket, window_at, hits)
     VALUES ($1, $2, date_trunc('minute', statement_timestamp()), 1)
     ON CONFLICT (user_id, bucket) DO UPDATE SET
       window_at = EXCLUDED.window_at,
       hits = CASE WHEN rate_limits.window_at < EXCLUDED.window_at THEN 1 ELSE rate_limits.hits + 1 END
     WHERE rate_limits.window_at < EXCLUDED.window_at OR rate_limits.hits < $3
     RETURNING window_at`,
    [userId, bucket, limit],
  );
  return rows[0]?.window_at;
}

/** Gives back one unit charged in `windowAt`, if that window is still current. */
async function refundWrite(pool: Pool, userId: string, bucket: WriteBucket, windowAt: Date): Promise<void> {
  await pool.query(
    `WITH emptied AS (
       DELETE FROM rate_limits WHERE user_id = $1 AND bucket = $2 AND window_at = $3 AND hits = 1
     )
     UPDATE rate_limits SET hits = hits - 1
     WHERE user_id = $1 AND bucket = $2 AND window_at = $3 AND hits > 1`,
    [userId, bucket, windowAt],
  );
}

function secondsLeft(nowMs: number): string {
  return String(60 - (Math.floor(nowMs / 1000) % 60));
}

export type RateLimitDependencies = { pool: Pool; limits?: RateLimits; now?: () => number };

/** The refusal of a request that is over its budget, which is new when the next minute begins. */
export function overBudget(reply: FastifyReply, nowMs: number): HttpError {
  reply.header("retry-after", secondsLeft(nowMs));
  return new HttpError("rate_limited", "The request limit was reached. Try again shortly.");
}

/** Must be registered after the principal hook. Returns the budgets of IP addresses. */
export function registerRateLimits(
  api: FastifyInstance,
  deps: RateLimitDependencies,
): { anonymous: MinuteCounter } {
  const limits = deps.limits ?? DEFAULT_RATE_LIMITS;
  const now = deps.now ?? Date.now;
  const reads = new MinuteCounter(limits.readsPerMinute);
  const anonymous = new MinuteCounter(limits.anonymousPerMinute);

  async function chargeWrites(
    request: FastifyRequest,
    reply: FastifyReply,
    userId: string,
  ): Promise<boolean> {
    const special = request.routeOptions.config.rateBucket;
    try {
      const charged =
        special === undefined
          ? undefined
          : await chargeWrite(deps.pool, userId, special, limits.writesPerMinute[special]);
      if (special !== undefined && charged === undefined) return false;
      if ((await chargeWrite(deps.pool, userId, "write", limits.writesPerMinute.write)) !== undefined)
        return true;
      // The general budget refused, so the special unit is given back.
      if (special !== undefined && charged !== undefined)
        await refundWrite(deps.pool, userId, special, charged);
      return false;
    } catch (error) {
      request.log.warn({ err: error }, "write budget check failed");
      reply.header("retry-after", "2");
      throw new HttpError("temporarily_unavailable", "The request limit could not be checked. Try again.");
    }
  }

  api.addHook("onRequest", async (request, reply) => {
    const principal = request.principal;
    const at = now();
    let allowed: boolean;
    if (request.routeOptions.config.contract?.access === "display") {
      allowed = !anonymous.isSpent(request.ip, at);
    } else if (principal === undefined) {
      allowed = anonymous.take(request.ip, at);
    } else if (request.method === "GET" || request.method === "HEAD") {
      allowed = reads.take(principal.userId, at);
    } else {
      allowed = await chargeWrites(request, reply, principal.userId);
    }
    if (!allowed) throw overBudget(reply, at);
  });
  return { anonymous };
}
