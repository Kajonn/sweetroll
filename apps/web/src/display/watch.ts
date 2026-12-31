import type { ShownScene } from "@sweetroll/contracts";
import { address } from "../api/call.ts";

// What a display shows. It has no account: a secret of its own opens one
// stream, which brings the scene that the GM shows, and every picture on it.
// Whenever it is not sure that it may still show something, it shows nothing.

/** What pairing gave this screen. */
export type Credential = { readonly displayId: string; readonly secret: string };

export type DisplayState =
  | { readonly status: "connecting" | "nothing" | "lost" }
  /** A GM disconnected it. */
  | { readonly status: "over" }
  | {
      readonly status: "scene";
      readonly scene: ShownScene;
      /** Addresses of the pictures that are here: of the map, and by the address that the scene names. */
      readonly map: string;
      readonly faces: ReadonlyMap<string, string>;
    };

export type Display = {
  get(): DisplayState;
  subscribe(listener: () => void): () => void;
  /** Tries again now. */
  wake(): void;
  /** Forgets what it shows and leaves the server alone, until it is woken. */
  sleep(): void;
  stop(): void;
};

/** The server says something at least every 15 seconds. */
const SILENCE_MS = 45_000;
const PICTURE_MS = 10_000;
const FIRST_WAIT_MS = 1_000;
const LONGEST_WAIT_MS = 30_000;

const over = new Set([400, 401, 403, 404]);

export function watchDisplay({
  credential: { displayId, secret },
  fetch = (input, options) => globalThis.fetch(input, options),
  decode = decoded,
  random = Math.random,
}: {
  credential: Credential;
  fetch?: typeof globalThis.fetch;
  /** Makes a picture ready to be drawn. */
  decode?: (address: string) => Promise<void>;
  random?: () => number;
}): Display {
  const listeners = new Set<() => void>();
  let state: DisplayState = { status: "connecting" };
  let connection: AbortController | undefined;
  let again: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let latest: ShownScene | undefined;
  /** The pictures of the scene that is shown, by the address that it names. */
  const pictures = new Map<string, Promise<string>>();
  const faces = new Map<string, string>();

  function become(next: DisplayState): void {
    state = next;
    for (const listener of listeners) listener();
  }

  const ask = (path: string, signal: AbortSignal) =>
    fetch(path, {
      headers: { "X-Display-Secret": secret },
      // A cookie of someone who was signed in here has no part in this.
      credentials: "omit",
      cache: "no-store",
      signal,
    });

  /** Nothing of a scene stays on this device. */
  function forget(status: "connecting" | "nothing" | "lost" | "over"): void {
    latest = undefined;
    become({ status });
    drop(() => true);
  }

  function drop(isOld: (named: string) => boolean): void {
    for (const [named, picture] of pictures)
      if (isOld(named)) {
        pictures.delete(named);
        faces.delete(named);
        picture.then(URL.revokeObjectURL, () => {});
      }
  }

  async function open(): Promise<void> {
    disconnect();
    const mine = new AbortController();
    connection = mine;
    const { signal } = mine;
    const isMine = () => connection === mine;
    if (state.status !== "lost") forget("connecting");
    let silence: ReturnType<typeof setTimeout> | undefined;
    const heard = () => {
      clearTimeout(silence);
      silence = setTimeout(() => mine.abort(), SILENCE_MS);
    };
    try {
      heard();
      const response = await ask(address("/displays/{displayId}/events", { displayId }), signal);
      if (!isMine()) return;
      if (over.has(response.status)) return end();
      if (!response.ok || response.body === null) throw new Error(`The server answered ${response.status}.`);
      for await (const { event, data } of eventsOf(response.body, heard)) {
        if (!isMine()) return;
        failures = 0;
        if (event === "revoked") return end();
        if (event === "nothing") forget("nothing");
        if (event === "scene") void show(JSON.parse(data) as ShownScene, signal).catch(() => mine.abort());
      }
    } catch {
      // Whatever went wrong, it is tried again.
    } finally {
      clearTimeout(silence);
    }
    if (isMine()) tryLater();
  }

  function end(): void {
    disconnect();
    forget("over");
  }

  function tryLater(): void {
    disconnect();
    forget("lost");
    const wait = Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** failures);
    failures += 1;
    again = setTimeout(() => void open(), wait * (0.5 + random() / 2));
  }

  function disconnect(): void {
    clearTimeout(again);
    connection?.abort();
    connection = undefined;
  }

  /** The tokens change together with the map that they stand on. */
  async function show(scene: ShownScene, signal: AbortSignal): Promise<void> {
    latest = scene;
    // Another scene has nothing to do with what was here.
    if (state.status !== "scene" || state.scene.sceneId !== scene.sceneId) become({ status: "connecting" });
    // What is shown stays until then, so that nothing flickers when a GM reveals more.
    const map = await pictureOf(scene.imageUrl, signal);
    await decode(map);
    if (latest !== scene || signal.aborted) return;
    const named = new Set([scene.imageUrl, ...scene.tokens.map(({ imageUrl }) => imageUrl)]);
    become({ status: "scene", scene, map, faces: new Map(faces) });
    drop((address) => !named.has(address));
    for (const { imageUrl } of scene.tokens) if (imageUrl !== null) void face(imageUrl, signal);
  }

  /** A token has its letters until its picture is there, and keeps them when it does not come. */
  async function face(named: string, signal: AbortSignal): Promise<void> {
    if (faces.has(named)) return;
    const picture = await pictureOf(named, signal).catch(() => undefined);
    if (picture === undefined || faces.has(named) || !pictures.has(named)) return;
    faces.set(named, picture);
    if (state.status === "scene") become({ ...state, faces: new Map(faces) });
  }

  function pictureOf(named: string, signal: AbortSignal): Promise<string> {
    const kept = pictures.get(named);
    if (kept) return kept;
    const picture = (async () => {
      const limit = AbortSignal.any([signal, AbortSignal.timeout(PICTURE_MS)]);
      const [path = "", query] = named.split("?");
      const response = await ask(`${address(path)}?${query}`, limit);
      if (!response.ok) throw new Error(`The server answered ${response.status}.`);
      return URL.createObjectURL(await response.blob());
    })();
    pictures.set(named, picture);
    picture.catch(() => pictures.delete(named));
    return picture;
  }

  void open();
  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    wake() {
      if (connection !== undefined || state.status === "over") return;
      failures = 0;
      void open();
    },
    sleep() {
      if (state.status === "over") return;
      disconnect();
      forget("lost");
    },
    stop() {
      listeners.clear();
      disconnect();
      forget("lost");
    },
  };
}

async function decoded(address: string): Promise<void> {
  const picture = new Image();
  picture.src = address;
  await picture.decode();
}

type Heard = { readonly event: string; readonly data: string };

/** The events of a stream. `EventSource` cannot send the secret. */
export async function* eventsOf(
  body: ReadableStream<Uint8Array>,
  onHeard: () => void = () => {},
): AsyncGenerator<Heard> {
  const reader = body.getReader();
  const letters = new TextDecoder();
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      onHeard();
      text += letters.decode(value, { stream: true });
      const parts = text.split("\n\n");
      text = parts.pop() ?? "";
      for (const part of parts) {
        const said = new Map(part.split("\n").map((line) => pairOf(line)));
        const [event, data] = [said.get("event"), said.get("data")];
        if (event !== undefined && data !== undefined) yield { event, data };
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

function pairOf(line: string): [name: string, value: string] {
  const at = line.indexOf(":");
  return at < 0 ? [line, ""] : [line.slice(0, at), line.slice(at + 1).trimStart()];
}
