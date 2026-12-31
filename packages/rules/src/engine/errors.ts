// The engine has no logger. Callers pass a reporter so that unexpected
// failures reach their logs with the caller's own request context.
export type FailureContext = { operation: string; requestId?: string | undefined };

export type ErrorReporter = (error: unknown, context: FailureContext) => void;

export const ignoreErrors: ErrorReporter = () => undefined;
