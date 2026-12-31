import type { Change } from "@sweetroll/contracts";
import { takeStream } from "../early/early.ts";

// Hears of changes on the server. The stream says `ready` whenever something
// may have been missed, and then the screen reads again what it shows. While
// there is no stream, the screen reads every minute.

const PATIENCE_MS = 1_000;
const FALLBACK_MS = 60_000;
/** Everyone loses the stream at once when the server restarts, and must not return at once. */
const SPREAD_MS = 3_000;
const LONGEST_MS = 60_000;
/** A page that nobody sees for longer gives its connection back. */
const UNSEEN_MS = 30_000;

export type Following = {
  /** The network is back, or someone signed in: try again now. */
  wake(): void;
  stop(): void;
};

export function follow({
  url,
  onBehind,
  onChange,
  connect = (url) => takeStream(url) ?? new EventSource(url),
  random = Math.random,
}: {
  url: string;
  onBehind: () => void;
  onChange: (change: Change) => void;
  connect?: (url: string) => EventSource;
  random?: () => number;
}): Following {
  let source: EventSource | undefined;
  let ready = false;
  let failures = 0;
  /** Whether a read followed since the stream was refused. */
  let asked = false;
  let again: ReturnType<typeof setTimeout> | undefined;
  let fallback: ReturnType<typeof setTimeout> | undefined;
  let unseen: ReturnType<typeof setTimeout> | undefined;

  function open(): void {
    close();
    waitForStream(PATIENCE_MS);
    source = connect(url);
    source.addEventListener("ready", () => {
      ready = true;
      asked = false;
      failures = 0;
      clearTimeout(fallback);
      onBehind();
    });
    source.addEventListener("change", (event: MessageEvent<string>) => onChange(JSON.parse(event.data)));
    source.addEventListener("error", () => {
      const wasReady = ready;
      close();
      // Refused or unreachable: a read tells which. A stream also ends when
      // someone loses their access, and then this read finds out.
      if (!wasReady && !asked) onBehind();
      asked ||= !wasReady;
      waitForStream(FALLBACK_MS);
      again = setTimeout(open, random() * Math.min(LONGEST_MS, SPREAD_MS * 2 ** failures));
      failures += 1;
    });
  }

  function waitForStream(delay: number): void {
    clearTimeout(fallback);
    fallback = setTimeout(() => {
      onBehind();
      waitForStream(FALLBACK_MS);
    }, delay);
  }

  function close(): void {
    ready = false;
    source?.close();
    source = undefined;
    clearTimeout(again);
    clearTimeout(fallback);
  }

  function seen(): void {
    clearTimeout(unseen);
    if (document.visibilityState === "hidden") unseen = setTimeout(close, UNSEEN_MS);
    else if (source === undefined) wake();
  }

  function wake(): void {
    if (ready) return;
    failures = 0;
    if (document.visibilityState === "visible") open();
  }

  document.addEventListener("visibilitychange", seen);
  open();
  return {
    wake,
    stop() {
      document.removeEventListener("visibilitychange", seen);
      clearTimeout(unseen);
      close();
    },
  };
}
