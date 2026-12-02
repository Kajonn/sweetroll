import pino, { type Logger } from "pino";

import type { LogLevel } from "./config.js";

// Allow-list for logged errors (design Section 14). PostgreSQL errors also
// carry row values (`detail`) and SQL text (`where`, `internalQuery`).
const LOGGED_ERROR_FIELDS = ["type", "message", "stack", "code", "constraint", "statusCode"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function allowListed(serialized: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const field of LOGGED_ERROR_FIELDS) {
    const value = serialized[field];
    if (typeof value === "string" || typeof value === "number") safe[field] = value;
  }
  if (Array.isArray(serialized.aggregateErrors)) {
    safe.aggregateErrors = serialized.aggregateErrors.filter(isRecord).map(allowListed);
  }
  return safe;
}

/** pino's error serializer, reduced to the allow-listed fields. */
export function serializeError(error: unknown): Record<string, unknown> {
  // A thrown non-error value is reported by its type only.
  if (!isRecord(error) || typeof error.message !== "string") return { type: typeof error };
  return allowListed(pino.stdSerializers.err(error as unknown as Error) as unknown as Record<string, unknown>);
}

export function createLogger(level: LogLevel): Logger {
  return pino({
    base: { service: "sweetroll" },
    level,
    serializers: { err: serializeError },
    redact: {
      paths: ["req.headers.authorization", "req.headers.cookie", "databaseUrl"],
      censor: "[REDACTED]",
    },
  });
}
