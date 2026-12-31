import wasm from "@dimforge/rapier3d-deterministic/rapier_wasm3d_bg.wasm?url";
import hullFile from "./hulls.bin?url";
import { readHulls } from "./hulls.ts";
import type { Answer, Question } from "./physics.ts";
import { startRapier } from "./rapier.ts";
import { record } from "./recording.ts";

// Computes throws beside the page, which goes on to draw and to answer taps.

const page = self as unknown as {
  onmessage: (event: MessageEvent<Question>) => void;
  postMessage(answer: Answer, transfer?: Transferable[]): void;
};

const load = async (file: string) => {
  const answer = await fetch(file);
  if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
  return answer;
};

const starting = Promise.all([
  startRapier(load(wasm)),
  load(hullFile)
    .then((file) => file.arrayBuffer())
    .then(readHulls),
]);

starting.then(
  () => page.postMessage({ ready: true }),
  (error: unknown) => page.postMessage({ ready: false, error: String(error) }),
);

page.onmessage = async ({ data: { id, thrown } }) => {
  try {
    const recording = record(...(await starting), thrown);
    page.postMessage({ id, recording }, recording ? [recording.poses.buffer] : []);
  } catch {
    page.postMessage({ id, recording: undefined });
  }
};
