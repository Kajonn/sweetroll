import { loadModels } from "./models.ts";
import { type Color, createPainter, readColor } from "./painter.ts";
import type { Recording } from "./recording.ts";
import { type Showing, showingOf } from "./showing.ts";
import type { Die } from "./simulation.ts";
import styles from "./stage.module.css";

// The canvas over the page on which dice fall. There is one for all throws,
// and it is hidden while there is none.

export type Fall = {
  readonly dice: readonly Die[];
  /** The color of whoever threw them. */
  readonly color: string;
  readonly recording: Recording;
  /** When they begin to fall, as `performance.now()` tells the time. */
  readonly startsAt: number;
};

export type Show = {
  /** Done when the dice lie, so that what they show can be told, and also when they go before. */
  readonly landed: Promise<void>;
  /** From here on they lie as they do for whoever threw them. */
  correct(poses: Float32Array): void;
  stop(): void;
};

export type Stage = { show(fall: Fall): Show };

type Running = {
  readonly dice: readonly Die[];
  readonly color: Color;
  readonly showing: Showing;
  readonly startsAt: number;
  readonly poses: Float32Array;
  corrected?: Float32Array;
  stop(): void;
};

let opened: Promise<Stage> | undefined;

/** Fails where the browser cannot draw the dice. */
export function openStage(): Promise<Stage> {
  if (opened === undefined) {
    const forget = () => {
      opened = undefined;
    };
    opened = open(forget);
    opened.catch(forget);
  }
  return opened;
}

async function open(forget: () => void): Promise<Stage> {
  const models = await loadModels();
  const canvas = document.createElement("canvas");
  canvas.className = styles.stage ?? "";
  canvas.ariaHidden = "true";
  canvas.dataset.dice = "";
  canvas.hidden = true;
  const painter = createPainter(canvas, models);
  document.body.prepend(canvas);

  const running = new Set<Running>();
  let next: number | undefined;

  function draw(): void {
    const now = performance.now();
    painter.paint(
      [...running].map(({ dice, color, showing, startsAt, poses, corrected }) => {
        const opacity = showing.at(now - startsAt, poses);
        const isOver = corrected !== undefined && now - startsAt >= showing.lies;
        return { dice, color, view: showing.view, poses: isOver ? corrected : poses, opacity };
      }),
    );
    next = running.size === 0 ? undefined : requestAnimationFrame(draw);
  }

  const stopAll = () => {
    for (const { stop } of running) stop();
  };
  // Nobody sees them, and nothing should wait for them.
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && stopAll());
  canvas.addEventListener("webglcontextlost", () => {
    stopAll();
    canvas.remove();
    forget();
  });

  return {
    show({ dice, color, recording, startsAt }) {
      const showing = showingOf(recording);
      const { promise: landed, resolve: land } = Promise.withResolvers<void>();
      const from = performance.now() - startsAt;
      const timers = [setTimeout(land, showing.lies - from), setTimeout(() => stop(), showing.gone - from)];
      const stop = () => {
        for (const timer of timers) clearTimeout(timer);
        running.delete(one);
        canvas.hidden = running.size === 0;
        land();
      };
      const poses = new Float32Array(recording.poses.length / (recording.ticks + 1));
      const one: Running = { dice, color: readColor(color), showing, startsAt, poses, stop };
      running.add(one);
      canvas.hidden = false;
      next ??= requestAnimationFrame(draw);
      return {
        landed,
        correct(poses) {
          one.corrected = poses;
        },
        stop,
      };
    },
  };
}
