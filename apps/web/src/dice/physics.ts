import type { Recording, Throw } from "./recording.ts";

// The page's side of the worker. It starts once, with the first throw or a
// moment before, and is there for the next ones.

export type Question = { readonly id: number; readonly thrown: Throw };
export type Answer =
  | { readonly ready: true }
  | { readonly ready: false; readonly error: string }
  | { readonly id: number; readonly recording: Recording | undefined };

/** Computes a throw. Undefined when it cannot, or when the dice do not come to rest. */
export type Physics = (thrown: Throw) => Promise<Recording | undefined>;

let started: Promise<Physics> | undefined;

/** Fails where the browser cannot do it. Another wish after that tries again. */
export function startPhysics(): Promise<Physics> {
  if (started === undefined) {
    const forget = () => {
      started = undefined;
    };
    started = start(forget);
    started.catch(forget);
  }
  return started;
}

function start(forget: () => void): Promise<Physics> {
  return new Promise((resolve, reject) => {
    const waiting = new Map<number, (recording: Recording | undefined) => void>();
    let last = 0;
    const fail = (reason: string) => {
      forget();
      worker.terminate();
      for (const answer of waiting.values()) answer(undefined);
      waiting.clear();
      reject(new Error(reason));
    };
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module", name: "dice" });
    worker.onerror = () => fail("The worker for the dice broke.");
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      if ("id" in data) {
        waiting.get(data.id)?.(data.recording);
        waiting.delete(data.id);
      } else if (!data.ready) fail(data.error);
      else
        resolve(
          (thrown) =>
            new Promise((answer) => {
              last += 1;
              waiting.set(last, answer);
              worker.postMessage({ id: last, thrown } satisfies Question);
            }),
        );
    };
  });
}
