import { CloudOff, RefreshCw, TriangleAlert } from "lucide-react";
import { ApiError } from "../api/call.ts";
import { Button } from "../design/Button.tsx";
import { Notice } from "../design/Surface.tsx";
import { texts } from "../i18n/texts.ts";

const t = texts("problem", {
  unreachable: "There is no connection to the server.",
  unauthenticated: "Your sign-in is over. Sign in again.",
  forbidden: "You are not allowed to do this.",
  not_found: "This does not exist any more, or you have no access to it.",
  conflict: "This was changed somewhere else in the meantime. Look at it again and retry.",
  rate_limited: "Too much at once. Wait a minute and try again.",
  temporarily_unavailable: "The server is busy. Try again in a moment.",
  unknown: "Something went wrong.",
  reference: "Reference: {id}",
  retry: "Try again",
});

const KNOWN = new Set([
  "unreachable",
  "unauthenticated",
  "forbidden",
  "not_found",
  "conflict",
  "rate_limited",
  "temporarily_unavailable",
] as const);
type Known = typeof KNOWN extends Set<infer Code> ? Code : never;
/** The server says in words what is wrong with what someone typed. */
const SAYS_ITSELF = new Set(["bad_request", "unprocessable", "too_large"]);

/** What happened, in words for the person whom it happened to. */
export function problemText(error: unknown): string {
  if (!(error instanceof ApiError)) return t("unknown");
  if (KNOWN.has(error.code as Known)) return t(error.code as Known);
  return SAYS_ITSELF.has(error.code) ? error.message : t("unknown");
}

/** The number that finds a fault in the server's log. */
const referenceOf = (error: unknown) =>
  error instanceof ApiError && error.status >= 500 ? error.requestId : undefined;

export function Problem({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  // The shell asks for the sign-in already, once for the whole screen.
  if (error instanceof ApiError && error.code === "unauthenticated") return null;
  const reference = referenceOf(error);
  const lost = error instanceof ApiError && error.code === "unreachable";
  return (
    <Notice
      tone={lost ? "warn" : "danger"}
      icon={lost ? CloudOff : TriangleAlert}
      title={problemText(error)}
      urgent
      action={
        onRetry && (
          <Button icon={RefreshCw} onClick={onRetry}>
            {t("retry")}
          </Button>
        )
      }
    >
      {reference && t("reference", { id: reference })}
    </Notice>
  );
}
