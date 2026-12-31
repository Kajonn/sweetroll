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

type Drawn = { hue: number; inside: boolean; width: number; height: number };

/** What of the dice is on the screen right now: their hue, and whether none is cut off. */
export const drawnDice = (page: Page): Promise<Drawn | undefined> =>
  fallingDice(page).evaluate(
    (canvas) =>
      new Promise<Drawn | undefined>((resolve) => {
        // After the app has drawn, and before the browser clears it.
        requestAnimationFrame(() => {
          const { width, height } = canvas as HTMLCanvasElement;
          const pen = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d");
          pen?.drawImage(canvas as HTMLCanvasElement, 0, 0);
          const pixels = pen?.getImageData(0, 0, width, height).data ?? new Uint8ClampedArray();
          let [x, y, count, inside] = [0, 0, 0, true];
          for (let at = 0; at < width * height; at += 1) {
            const [red = 0, green = 0, blue = 0, alpha = 0] = pixels.subarray(at * 4, at * 4 + 4);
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
          const hue = (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
          resolve(count === 0 ? undefined : { hue, inside, width, height });
        });
      }),
  );

/** Waits until dice of a color fall on the page, all of them in sight. */
export async function expectDice(page: Page, { hue }: { hue: number }): Promise<void> {
  await expect(fallingDice(page)).toBeVisible();
  await expect
    .poll(async () => {
      const drawn = await drawnDice(page).catch(() => undefined);
      return drawn && drawn.inside && Math.abs(((drawn.hue - hue + 540) % 360) - 180) < 12;
    })
    .toBe(true);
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
