import type { Early } from "./early.ts";

// Runs before the page is drawn and while the app still loads: it sets the
// theme, and asks for what the first screen will ask for, so that the answers
// arrive with the app instead of one after another behind it. tools/early.ts
// puts it into index.html as it is, so it imports only types.

/** The files of screens that load by themselves: a pattern of the address, and what it needs. */
declare const SCREENS: readonly (readonly [address: string, files: readonly string[]])[];

(() => {
  const stored = (name: string): string | null => {
    try {
      return localStorage.getItem(`sweetroll.${name}`);
    } catch {
      return null;
    }
  };

  // As src/session/theme.ts resolves it.
  let theme = stored("theme");
  try {
    theme ??= JSON.parse(stored("account") ?? "null")?.preferences.theme;
  } catch {}
  if (theme !== "light" && theme !== "dark")
    theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = theme;

  const [path = ""] = (location.pathname === "/" ? (stored("last") ?? "") : location.pathname).split("?");
  for (const [address, files] of SCREENS) {
    if (!new RegExp(address).test(path)) continue;
    for (const href of files) {
      const link = document.createElement("link");
      const [rel, as] = href.endsWith(".css") ? ["preload", "style"] : ["modulepreload", "script"];
      // As the app asks for its files, or the browser would load them twice.
      Object.assign(link, { rel, as, href, crossOrigin: "" });
      document.head.append(link);
    }
  }

  // Someone signed out without a connection. The server has to hear of that first.
  if (stored("ending") !== null) return;
  const early: Early = { answers: new Map(), streams: new Map() };
  window.early = early;
  const ask = (address: string) => {
    const answer = fetch(address, { signal: AbortSignal.timeout(20_000) });
    answer.catch(() => {});
    early.answers.set(address, answer);
  };
  ask("/api/v1/session");

  const id = /^\/characters\/([\da-f-]{36})(\/|$)/.exec(path)?.[1];
  if (id === undefined) return;
  const character = `/api/v1/characters/${id}`;
  const source = new EventSource(`${character}/events`);
  const heard: MessageEvent[] = [];
  early.streams.set(source.url, { source, heard });
  /** Listens until the app takes the stream over. */
  const on = (name: string, listener: (event: MessageEvent) => void) =>
    source.addEventListener(name, (event) => {
      if (early.streams.has(source.url)) listener(event as MessageEvent);
    });
  // The same order as in src/sync/follow.ts: a read after `ready` misses nothing.
  on("ready", (event) => {
    heard.push(event);
    ask(`${character}/play`);
  });
  on("change", (event) => heard.push(event));
  on("error", () => {
    // Whoever needs it connects again, and knows how long to wait.
    source.close();
    early.streams.delete(source.url);
  });
})();
