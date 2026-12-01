import type { Logger } from "pino";

/**
 * Where an unexpected module failure happened (design Section 11.4). Only the
 * operation name and request ID are reported: never request bodies, tokens,
 * cookies, display secrets, character state or content bodies (Section 14).
 */
export type FailureContext = { operation: string; requestId?: string | undefined };

/** Reports a programmer error or infrastructure failure that a module turns into a sanitized result. */
export type ErrorReporter = (error: unknown, context: FailureContext) => void;

/** Default for compositions without a logger, such as most tests. */
export const ignoreErrors: ErrorReporter = () => undefined;

export function createErrorReporter(logger: Pick<Logger, "error">): ErrorReporter {
  return (error, { operation, requestId }) => {
    logger.error(
      { err: error, operation, ...(requestId === undefined ? {} : { requestId }) },
      "module operation failed",
    );
  };
}

// SQLSTATE class 08 (connection exception), 53300 (too many connections),
// 57P01-57P03 (server shutting down or not accepting connections), and the
// request pool's own timeouts (issue #103): 57014 (statement timeout or
// cancel) and 55P03 (lock timeout). A retry may succeed for all of them.
const UNAVAILABLE_SQLSTATE = /^(08[0-9A-Z]{3}|53300|57P0[123]|57014|55P03)$/;
// Socket errors of a database host that is down or briefly unreachable.
const CONNECTION_ERRNO = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EPIPE", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH"]);
// node-postgres raises these as plain errors without a code.
const CONNECTION_MESSAGE = [
  /^timeout exceeded when trying to connect$/,
  /^Connection terminated/,
  /^Client has encountered a connection error and is not queryable$/,
];

/**
 * True when PostgreSQL could not be reached or dropped the connection: a pool
 * acquire timeout, a terminated connection or a connection-class SQLSTATE.
 * Such failures are retryable and become `temporarily_unavailable`.
 */
export function isDatabaseUnavailable(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === "object" && current !== null; depth += 1) {
    const { code, message, errors } = current as { code?: unknown; message?: unknown; errors?: unknown };
    if (typeof code === "string" && (UNAVAILABLE_SQLSTATE.test(code) || CONNECTION_ERRNO.has(code))) return true;
    if (typeof message === "string" && CONNECTION_MESSAGE.some((pattern) => pattern.test(message))) return true;
    if (Array.isArray(errors) && errors.some((inner) => isDatabaseUnavailable(inner))) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

export type UnexpectedFailure = { code: "internal" | "temporarily_unavailable"; message: string };

/** The sanitized result for an exception a module did not expect. */
export function unexpectedFailure(error: unknown, internalMessage = "An internal error occurred."): UnexpectedFailure {
  return isDatabaseUnavailable(error)
    ? { code: "temporarily_unavailable", message: "A temporary infrastructure failure occurred." }
    : { code: "internal", message: internalMessage };
}

/**
 * Catch-site handler for a module whose error union contains both `internal`
 * and `temporarily_unavailable`: reports the failure as `<scope>.<operation>`
 * and returns the sanitized result.
 */
export function moduleFailures(reporter: ErrorReporter | undefined, scope: string) {
  const report = reporter ?? ignoreErrors;
  return (
    operation: string,
    error: unknown,
    ctx?: { requestId?: string | undefined },
  ): { ok: false; error: UnexpectedFailure } => {
    report(error, { operation: `${scope}.${operation}`, requestId: ctx?.requestId });
    return { ok: false, error: unexpectedFailure(error) };
  };
}
