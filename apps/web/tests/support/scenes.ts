import { randomUUID } from "node:crypto";
import type { CDPSession, Locator, Page } from "@playwright/test";
import { expect } from "./app.ts";
import { api } from "./data.ts";

// Scenes, the displays that show them, and hands on a map.

const key = () => ({ idempotencyKey: randomUUID() });

type Point = { readonly x: number; readonly y: number };
/** A place on the map, as parts of its width and height. */
export type Place = readonly [x: number, y: number];

/** A map of one color, as a file from someone's device. */
export async function map(page: Page, color: Color, name = "the_old-mill.png") {
  const data = await page.evaluate((color) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 800, height: 500 });
    const pen = canvas.getContext("2d");
    if (pen === null) throw new Error("no canvas");
    pen.fillStyle = color;
    pen.fillRect(0, 0, 800, 500);
    return canvas.toDataURL("image/png").split(",")[1] ?? "";
  }, `rgb(${COLORS[color]})`);
  return { name, mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

/** Makes a scene, all of it under the fog. */
export async function scene(
  gm: Page,
  campaignId: string,
  name: string,
  color: Color = "blue",
): Promise<string> {
  const { buffer, mimeType: contentType } = await map(gm, color);
  const picture = { name, contentType, dataBase64: buffer.toString("base64"), ...key() };
  const { fileId } = await api<{ fileId: string }>(gm, "POST", `/campaigns/${campaignId}/images`, picture);
  const { sceneId } = await api<{ sceneId: string }>(gm, "POST", `/campaigns/${campaignId}/scenes`, {
    backgroundFileId: fileId,
    ...key(),
  });
  return sceneId;
}

type SceneNow = {
  revision: number;
  fog: { mode: string; runs: { x: number; y: number; r: number }[] }[];
  tokens: {
    tokenId: string;
    label: string;
    x: number;
    y: number;
    size: number;
    imageFileId: string | null;
  }[];
};
export const sceneNow = (gm: Page, sceneId: string) => api<SceneNow>(gm, "GET", `/scenes/${sceneId}`);

/** Reveals or conceals one spot, as another GM or another tab does. */
export async function fogAt(gm: Page, sceneId: string, [x, y]: Place, r = 1, mode = "reveal"): Promise<void> {
  const { revision: expectedSceneRevision } = await sceneNow(gm, sceneId);
  const op = { mode, runs: [{ x, y, r }] };
  await api(gm, "POST", `/scenes/${sceneId}/fog-edits`, { op, expectedSceneRevision, ...key() });
}

export async function tokenAt(
  gm: Page,
  sceneId: string,
  label: string,
  [x, y]: Place,
  more: { visible?: boolean; size?: number } = {},
): Promise<void> {
  const { revision: expectedSceneRevision } = await sceneNow(gm, sceneId);
  const token = { label, x, y, size: 0.1, visible: true, imageFileId: null, ...more };
  await api(gm, "POST", `/scenes/${sceneId}/tokens`, { ...token, expectedSceneRevision, ...key() });
}

export const show = (gm: Page, campaignId: string, sceneId: string | null) =>
  api(gm, "PUT", `/campaigns/${campaignId}/shown-scene`, { sceneId, ...key() });

/** Makes the page a display of the campaign. */
export async function pair(gm: Page, campaignId: string, display: Page): Promise<void> {
  const { code } = await api<{ code: string }>(gm, "POST", `/campaigns/${campaignId}/display-codes`);
  await display.goto("/display");
  await display.getByRole("textbox", { name: "Display code" }).fill(code);
  await display.getByRole("button", { name: "Connect" }).click();
  await expect(display.getByText("This display is connected").or(shownMap(display))).toBeVisible();
}

export const shownMap = (display: Page) => display.getByRole("img", { name: "What the GM shows" });
export const shownTokens = (display: Page) => display.getByRole("list", { name: "On the map" });

/** What can be on a map here. The fog is `dark`. */
const COLORS = { dark: [0, 0, 0], blue: [35, 84, 119], sand: [201, 173, 120] } as const;
type Color = keyof typeof COLORS;

/** The colors that a display really shows at these places of its map. */
export async function colorsAt(display: Page, ...places: readonly Place[]): Promise<string[]> {
  if (!(await shownMap(display).isVisible())) return ["no map"];
  const pixels = await shownMap(display).evaluate((image, places) => {
    if (!(image instanceof HTMLImageElement) || !image.complete) return [];
    const [width, height] = [image.naturalWidth, image.naturalHeight];
    const pen = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d");
    pen?.drawImage(image, 0, 0);
    return places.map(([x, y]) => [
      ...(pen?.getImageData(Math.floor(x * width), Math.floor(y * height), 1, 1).data.slice(0, 3) ?? []),
    ]);
  }, places);
  // The picture is compressed, which changes a color a little.
  const isNear = (pixel: number[], color: Color) =>
    pixel.every((part, place) => Math.abs(part - (COLORS[color][place] ?? 0)) <= 3);
  const names = Object.keys(COLORS) as Color[];
  return pixels.map((pixel) => names.find((name) => isNear(pixel, name)) ?? `rgb(${pixel})`);
}

export const editorMap = (gm: Page, name: string) => gm.getByRole("application", { name: `Map of ${name}` });

/** Where a place of the map is on the screen now. */
export async function pointOn(board: Locator, [x, y]: Place): Promise<Point> {
  const picture = board.locator("img").first();
  await expect(board.locator("canvas").first()).toBeAttached();
  await board.scrollIntoViewIfNeeded();
  const box = await picture.boundingBox();
  if (box === null) throw new Error("The map is not there.");
  return { x: box.x + x * box.width, y: box.y + y * box.height };
}

/** One hand on the map: it goes down, along, and up. */
export type Hand = {
  down: (at: Place) => Promise<void>;
  to: (at: Place) => Promise<void>;
  up: () => Promise<void>;
};

export function mouseOn(board: Locator): Hand {
  const { mouse } = board.page();
  return {
    async down(at) {
      const { x, y } = await pointOn(board, at);
      await mouse.move(x, y);
      await mouse.down();
    },
    async to(at) {
      const { x, y } = await pointOn(board, at);
      await mouse.move(x, y, { steps: 6 });
    },
    up: () => mouse.up(),
  };
}

type Touches = "touchStart" | "touchMove" | "touchEnd" | "touchCancel";
/** Any number of fingers, as the browser gets them from a screen. */
export async function touch(page: Page, type: Touches, ...points: readonly Point[]): Promise<void> {
  const screen = screens.get(page) ?? page.context().newCDPSession(page);
  screens.set(page, screen);
  const touchPoints = points.map(({ x, y }, id) => ({ x, y, id }));
  await (await screen).send("Input.dispatchTouchEvent", { type, touchPoints });
}
const screens = new WeakMap<Page, Promise<CDPSession>>();

export function fingerOn(board: Locator): Hand {
  const page = board.page();
  let last: Place = [0, 0];
  return {
    async down(at) {
      last = at;
      await touch(page, "touchStart", await pointOn(board, at));
    },
    async to(at) {
      const [from, steps] = [last, 6];
      for (let step = 1; step <= steps; step += 1) {
        const part = (start: number, end: number) => start + ((end - start) * step) / steps;
        await touch(page, "touchMove", await pointOn(board, [part(from[0], at[0]), part(from[1], at[1])]));
      }
      last = at;
    },
    up: () => touch(page, "touchEnd"),
  };
}

export async function drag(hand: Hand, from: Place, to: Place): Promise<void> {
  await hand.down(from);
  await hand.to(to);
  await hand.up();
}
