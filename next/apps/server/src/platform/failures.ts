import type { ErrorReporter } from "@sweetroll/rules";
import type { Logger } from "pino";

// SQLSTATE class 08 (connection exception), 53300 (too many connections),
// 57P01-57P03 (server shutting down or not accepting connections), 57014
// (statement timeout or cancel) and 55P03 (lock timeout). A retry may succeed.
const UNAVAILABLE_SQLSTATE = /^(08[0-9A-Z]{3}|53300|57P0[123]|57014|55P03)$/;
// Socket errors of a database host that is down or briefly unreachable.
const CONNECTION_ERRNO = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
]);
// node-postgres raises these as plain errors without a code.
const CONNECTION_MESSAGE = [
  /^timeout exceeded when trying to connect$/,
  /^Connection terminated/,
  /^Client has encountered a connection error and is not queryable$/,
];

/**
 * True when PostgreSQL could not be reached, dropped the connection or timed
 * out. Such failures are retryable and become `temporarily_unavailable`.
 */
export function isDatabaseUnavailable(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === "object" && current !== null; depth += 1) {
    const { code, message, errors } = current as { code?: unknown; message?: unknown; errors?: unknown };
    if (typeof code === "string" && (UNAVAILABLE_SQLSTATE.test(code) || CONNECTION_ERRNO.has(code)))
      return true;
    if (typeof message === "string" && CONNECTION_MESSAGE.some((pattern) => pattern.test(message)))
      return true;
    if (Array.isArray(errors) && errors.some((inner) => isDatabaseUnavailable(inner))) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** True when a row cannot go because another row still refers to it. */
export const isForeignKeyViolation = (error: unknown): boolean =>
  (error as { code?: unknown } | null)?.code === "23503";

/** Logs unexpected failures with the operation and request ID, never request data. */
export function createErrorReporter(logger: Pick<Logger, "error">): ErrorReporter {
  return (error, { operation, requestId }) => {
    logger.error(
      { err: error, operation, ...(requestId === undefined ? {} : { requestId }) },
      "operation failed",
    );
  };
}
