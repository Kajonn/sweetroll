import type { SystemDocumentV1 } from "@sweetroll/rules/schema";
import type { PreferencesPatch, TableThrows } from "@sweetroll/contracts";
import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { api } from "./data.ts";
import { trailDocument } from "./trail.ts";

// Rules with a roll for each die that can be thrown, and for many at once.

const ROLLS = {
  "Throw a d4": "d4",
  "Throw a d6": "d6",
  "Throw a d8": "d8",
  "Throw a d10": "d10",
  "Throw a d12": "d12",
  "Throw a d20": "d20",
  "Throw them all": "d4 + d6 + d8 + d10 + d12 + d20 + 2",
  "Throw twenty": "20d6",
  "Throw a d100": "d100",
  "Throw a pool": `group("dice", "Dice", dice(6, 6))`,
} as const;
export type Roll = keyof typeof ROLLS;

type RollAction = Extract<SystemDocumentV1["actions"][number], { kind: "roll" }>;
/** What shows less than a six is rolled again. */
const PUSHED: NonNullable<RollAction["pushPolicy"]> = {
  version: "1.0",
  maxAttempts: 1,
  successThreshold: 99,
  allowOnSuccess: true,
  groups: [{ groupId: "dice", lockedFaces: [6], reportedFaces: [] }],
};

export function diceRules(): SystemDocumentV1 {
  const document = structuredClone(trailDocument);
  for (const [at, [label, source]] of Object.entries(ROLLS).entries()) {
    const id = `throw_${at}`;
    document.expressions.push({
      id: `${id}_dice`,
      context: "roll",
      resultType: "number",
      source,
      fallback: 0,
    });
    document.actions.push({
      kind: "roll",
      id,
      label,
      expressionId: `${id}_dice`,
      inputs: [],
      outputTemplate: "{total}",
      ...(source.startsWith("group") ? { pushPolicy: PUSHED } : {}),
    });
    document.sheets[0]?.sections[0]?.elements.push({ kind: "action", id: `${id}_button`, actionId: id });
  }
  return document;
}

/** Changes how the person of the page sees dice. */
export const prefer = (page: Page, change: PreferencesPatch) =>
  api(page, "PATCH", "/session/preferences", { ...change, idempotencyKey: randomUUID() });

/** The canvas on which dice fall. It is hidden while there are none. */
export const fallingDice = (page: Page) => page.locator("canvas[data-dice]");

/**
 * Waits until dice are on the page, all of them in sight and in this color. It
 * looks at every frame itself, because dice are only there for a moment, and in
 * small, because a page that is watched has to go on drawing.
 */
export async function expectDice(page: Page, { hue }: { hue: number }): Promise<void> {
  const { width = 0, height = 0 } = page.viewportSize() ?? {};
  const seen = await fallingDice(page).evaluate(
    (element, { hue, wide }) => {
      const canvas = element as HTMLCanvasElement;
      const small = document.createElement("canvas");
      const pen = small.getContext("2d", { willReadFrequently: true });
      const look = () => {
        // Nothing was drawn on it yet.
        if (canvas.width === 0) return undefined;
        const scale = Math.min(1, 360 / Math.max(canvas.width, canvas.height));
        const [width, height] = [Math.ceil(canvas.width * scale), Math.ceil(canvas.height * scale)];
        Object.assign(small, { width, height });
        pen?.drawImage(canvas, 0, 0, width, height);
        const pixels = pen?.getImageData(0, 0, width, height).data ?? [];
        let [x, y, count, inside] = [0, 0, 0, true];
        for (let at = 0; at < width * height; at += 1) {
          const [red = 0, green = 0, blue = 0, alpha = 0] = [0, 1, 2, 3].map((part) => pixels[at * 4 + part]);
          const [most, least] = [Math.max(red, green, blue), Math.min(red, green, blue)];
          // Shadows and numbers have no color of their own.
          if (alpha < 250 || most - least < 40) continue;
          count += 1;
          const [column, line] = [at % width, Math.floor(at / width)];
          if (column === 0 || line === 0 || column === width - 1 || line === height - 1) inside = false;
          const sixth =
            most === red
              ? (green - blue) / (most - least)
              : most === green
                ? 2 + (blue - red) / (most - least)
                : 4 + (red - green) / (most - least);
          x += Math.cos((sixth * Math.PI) / 3);
          y += Math.sin((sixth * Math.PI) / 3);
        }
        const drawn = (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
        const isWanted =
          inside && Math.abs(((drawn - hue + 540) % 360) - 180) < 12 && width > height === wide;
        return count === 0 ? undefined : { isWanted, hue: drawn, inside, width, height };
      };
      return new Promise<ReturnType<typeof look>>((resolve) => {
        const end = performance.now() + 20_000;
        let last: ReturnType<typeof look>;
        // Asked for after the app asked for its own next frame, so the dice of this one are drawn.
        const next = () =>
          setTimeout(() =>
            requestAnimationFrame(() => {
              last = look() ?? last;
              if (last?.isWanted || performance.now() > end) resolve(last);
              else next();
            }),
          );
        next();
      });
    },
    // After the screen has turned, the dice of before do not count.
    { hue, wide: width > height },
    { timeout: 20_000 },
  );
  expect(seen).toMatchObject({ isWanted: true });
}

type Throw = TableThrows["throws"][number];

/** The throws that the page has heard of at its table, as they were last told. */
export function throwsHeard(page: Page): Map<string, Throw> {
  const heard = new Map<string, Throw>();
  page.on("response", async (response) => {
    if (!/\/campaigns\/[^/]+\/physical-rolls$/.test(new URL(response.url()).pathname)) return;
    const answer = (await response.json().catch(() => undefined)) as TableThrows | undefined;
    for (const thrown of answer?.throws ?? []) heard.set(thrown.attemptId, thrown);
  });
  return heard;
}

/** What the page has asked for to roll: the last word of each address. */
export function rollsAsked(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (request.method() === "POST" && /physical-rolls|\/actions\/|\/push$/.test(pathname))
      asked.push(/actions/.test(pathname) ? "ordinary" : (pathname.split("/").at(-1) ?? ""));
  });
  return asked;
}
