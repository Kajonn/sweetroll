import type { Page } from "@playwright/test";
import { expect, signedIn, someone, test } from "../support/app.ts";
import { press, tabTo } from "../support/keyboard.ts";
import {
  colorsAt,
  drag,
  editorMap,
  fingerOn,
  fogAt,
  map,
  mouseOn,
  pair,
  pointOn,
  scene,
  sceneNow,
  show,
  shownMap,
  shownTokens,
  tokenAt,
  touch,
} from "../support/scenes.ts";
import { campaign } from "../support/table.ts";

// Hands on a map, and what happens when something comes in between.

/** A GM in the editor of a scene. */
async function editing(gm: Page, more: { revealed?: boolean } = {}) {
  const id = await campaign(gm);
  const sceneId = await scene(gm, id, "Old mill");
  if (more.revealed) await fogAt(gm, sceneId, [0.5, 0.5]);
  const board = editorMap(gm, "Old mill");
  const open = async () => {
    await gm.goto(`/campaigns/${id}/scenes/${sceneId}`);
    await expect(board.locator("canvas").first()).toBeVisible();
  };
  return { id, sceneId, board, open, now: () => sceneNow(gm, sceneId) };
}
const reveal = (gm: Page) => gm.getByRole("button", { name: "Reveal", exact: true });

test("two GMs change the same scene, and nothing of either is lost", async ({ context }) => {
  const gm = await signedIn(context, someone());
  const { sceneId, board, open, now } = await editing(gm);
  await tokenAt(gm, sceneId, "Rowan", [0.2, 0.2]);
  await open();
  await gm.getByRole("radio", { name: "Fog" }).check();
  await drag(mouseOn(board), [0.4, 0.5], [0.6, 0.5]);
  // The other one was faster.
  await fogAt(gm, sceneId, [0.1, 0.1], 0.05);
  await reveal(gm).click();
  const starts = async () => (await now()).fog.map(({ runs }) => runs[0]?.x.toFixed(2));
  await expect.poll(starts).toEqual(["0.10", "0.40"]);
  await expect(reveal(gm)).toBeDisabled();
  await expect(gm.getByRole("alert")).toHaveCount(0);

  // Both move the same token: the first one counts, and the other sees where it went.
  await gm.getByRole("radio", { name: "Tokens" }).check();
  const rowan = board.getByRole("button", { name: /^Rowan/ });
  await expect(rowan).toBeVisible();
  let first = true;
  await gm.route("**/tokens/*", async (route) => {
    if (first) {
      first = false;
      const { tokens, revision } = await now();
      const other = { x: 0.8, y: 0.8, expectedSceneRevision: revision, idempotencyKey: crypto.randomUUID() };
      const path = `/api/v1/scenes/${sceneId}/tokens/${tokens[0]?.tokenId}`;
      const headers = { origin: new URL(gm.url()).origin };
      await gm.request.patch(path, { data: other, headers });
    }
    await route.continue();
  });
  await drag(mouseOn(board), [0.2, 0.2], [0.4, 0.2]);
  await expect(gm.getByText("This was changed somewhere else in the meantime")).toBeVisible();
  await expect(rowan).toHaveAttribute("style", /left: 80%/);
  expect((await now()).tokens).toMatchObject([{ x: 0.8, y: 0.8 }]);
});

test("a change whose answer is lost is made once", async ({ context }) => {
  const gm = await signedIn(context, someone());
  const { board, open, now } = await editing(gm);
  await open();
  await gm.getByRole("radio", { name: "Fog" }).check();
  await drag(mouseOn(board), [0.4, 0.5], [0.6, 0.5]);
  await gm.route(
    "**/fog-edits",
    async (route) => {
      await route.fetch();
      await route.abort("failed");
    },
    { times: 1 },
  );
  await reveal(gm).click();
  await gm.getByRole("button", { name: "Try again" }).click();
  await expect(reveal(gm)).toBeDisabled();
  await expect(gm.getByRole("button", { name: "Try again" })).toHaveCount(0);
  expect((await now()).fog).toHaveLength(1);
  await gm.reload();
  await expect(board.locator("canvas").first()).toBeVisible();
  expect((await now()).fog).toHaveLength(1);
});

test("a token goes where the hand puts it, also on a map that is larger than its frame", async ({
  device,
}) => {
  const context = await device({ hasTouch: true, viewport: { width: 768, height: 1024 } });
  const gm = await signedIn(context, someone());
  const { sceneId, board, open, now } = await editing(gm, { revealed: true });
  await tokenAt(gm, sceneId, "Rowan", [0.4, 0.5]);
  await open();
  const rowan = board.getByRole("button", { name: "Rowan, players see it" });
  const saved = async () => {
    const [token] = (await now()).tokens;
    return [token?.x.toFixed(2), token?.y.toFixed(2)];
  };
  const [mouse, finger] = [mouseOn(board), fingerOn(board)];
  await drag(mouse, [0.4, 0.5], [0.6, 0.3]);
  await expect.poll(saved).toEqual(["0.60", "0.30"]);

  // Two fingers: the map gets larger and the token stays where it is.
  const [left, right] = [await pointOn(board, [0.5, 0.4]), await pointOn(board, [0.6, 0.4])];
  await touch(gm, "touchStart", left);
  await touch(gm, "touchStart", left, right);
  const span = right.x - left.x;
  for (const by of [0.25, 0.5])
    await touch(gm, "touchMove", { ...left, x: left.x - span * by }, { ...right, x: right.x + span * by });
  await touch(gm, "touchEnd");
  await expect(gm.getByRole("button", { name: "Show the whole map" })).toBeVisible();
  const width = async () => (await board.locator("img").first().boundingBox())?.width ?? 0;
  expect((await width()) / ((await board.boundingBox())?.width ?? 1)).toBeCloseTo(2, 1);
  expect(await saved()).toEqual(["0.60", "0.30"]);
  await drag(finger, [0.6, 0.3], [0.5, 0.4]);
  await expect.poll(saved).toEqual(["0.50", "0.40"]);

  // What is given up does nothing.
  await mouse.down([0.5, 0.4]);
  await mouse.to([0.6, 0.5]);
  await gm.keyboard.press("Escape");
  await mouse.up();
  await finger.down([0.5, 0.4]);
  await finger.to([0.6, 0.5]);
  await touch(gm, "touchCancel");
  await expect(rowan).toHaveAttribute("style", /left: 50%/);
  // An empty place on the map moves the map, and no token.
  await drag(finger, [0.6, 0.6], [0.5, 0.5]);
  expect(await saved()).toEqual(["0.50", "0.40"]);
  await gm.getByRole("button", { name: "Show the whole map" }).click();
  await expect(gm.getByRole("button", { name: "Zoom out" })).toHaveCount(0);
  await expect
    .poll(async () => (await width()) / ((await board.boundingBox())?.width ?? 1))
    .toBeCloseTo(1, 1);

  // Tapped, then its place tapped.
  const tap = async (x: number, y: number) => drag(finger, [x, y], [x, y]);
  await tap(0.5, 0.4);
  await expect(rowan).toHaveAttribute("aria-pressed", "true");
  await tap(0.2, 0.8);
  await expect.poll(saved).toEqual(["0.20", "0.80"]);
  await gm.reload();
  await expect(rowan).toHaveAttribute("style", /left: 20%/);
});

test("tokens for GMs, more of the same kind, and one less", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const { id, sceneId, board, open, now } = await editing(gm, { revealed: true });
  await show(gm, id, sceneId);
  const display = await (await device()).newPage();
  await pair(gm, id, display);
  await open();
  await gm.getByRole("button", { name: "Add a token" }).click();
  await gm.getByRole("button", { name: "Choose the place" }).click();
  await expect(gm.getByText("Give it a name.")).toBeVisible();
  await gm.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Goblin");
  await gm.getByRole("button", { name: "Choose the place" }).click();
  const hand = mouseOn(board);
  await drag(hand, [0.3, 0.3], [0.3, 0.3]);
  await expect(shownTokens(display).getByRole("listitem")).toHaveText(["GGoblin"]);
  const list = gm.getByRole("list", { name: "Tokens" }).last();
  await list.getByRole("button", { name: /^Goblin/ }).click();
  await gm.getByRole("button", { name: "Duplicate Goblin" }).click();
  await expect(gm.getByRole("heading", { name: "Place Goblin 2" })).toBeVisible();
  await gm.keyboard.press("Escape");
  await expect(gm.getByRole("heading", { name: "Place Goblin 2" })).toHaveCount(0);
  await list.getByRole("button", { name: /^Goblin/ }).click();
  await gm.getByRole("button", { name: "Duplicate Goblin" }).click();
  await drag(hand, [0.6, 0.6], [0.6, 0.6]);
  await expect(shownTokens(display).getByRole("listitem")).toHaveText(["GGoblin", "G2Goblin 2"]);

  await gm.getByRole("button", { name: "Add a token" }).click();
  await gm.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Trap");
  await gm.getByRole("checkbox", { name: "Only GMs see it" }).check();
  await gm.getByRole("button", { name: "Choose the place" }).click();
  await drag(hand, [0.8, 0.8], [0.8, 0.8]);
  await expect(board.getByRole("button", { name: "Trap, only GMs see it" })).toBeVisible();
  await list.getByRole("button", { name: /^Goblin Players/ }).click();
  await gm.getByRole("button", { name: "Remove Goblin", exact: true }).click();
  await expect(shownTokens(display).getByRole("listitem")).toHaveText(["G2Goblin 2"]);
  expect((await now()).tokens.map(({ label }) => label)).toEqual(["Goblin 2", "Trap"]);
});

test("everything on a map with the keyboard", async ({ context, device }) => {
  test.setTimeout(30_000);
  const gm = await signedIn(context, someone());
  const { id, sceneId, board, open, now } = await editing(gm);
  await show(gm, id, sceneId);
  const display = await (await device()).newPage();
  await pair(gm, id, display);
  await open();
  await tabTo(gm.getByRole("radio", { name: "Tokens" }));
  await gm.keyboard.press("ArrowRight");
  await expect(gm.getByRole("radio", { name: "Fog" })).toBeChecked();
  await tabTo(board);
  // From the middle to the left, a dab at a time.
  for (let step = 0; step < 3; step += 1) {
    await gm.keyboard.press("Space");
    await gm.keyboard.press("Shift+ArrowLeft");
  }
  await gm.keyboard.press("Enter");
  await press(gm.getByRole("button", { name: "Undo" }));
  await press(reveal(gm));
  await expect
    .poll(() => colorsAt(display, [0.5, 0.5], [0.3, 0.5], [0.1, 0.5]))
    .toEqual(["blue", "blue", "dark"]);

  await gm.getByRole("radio", { name: "Fog" }).focus();
  await gm.keyboard.press("ArrowLeft");
  await press(gm.getByRole("button", { name: "Add a token" }));
  await gm.keyboard.type("Rowan");
  await press(gm.getByRole("button", { name: "Choose the place" }));
  await expect(board).toBeFocused();
  await gm.keyboard.press("ArrowLeft");
  await expect(gm.getByTestId("new-token")).toHaveAttribute("style", /left: 48%/);
  await gm.keyboard.press("Enter");
  const rowan = board.getByRole("button", { name: "Rowan, players see it" });
  await expect(rowan).toBeVisible();
  await expect(shownTokens(display).getByRole("listitem")).toHaveCount(1);

  // Several small steps are one move.
  const { revision } = await now();
  await tabTo(rowan);
  for (let step = 0; step < 4; step += 1) await gm.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await now()).tokens[0]?.x).toBeCloseTo(0.44, 3);
  expect((await now()).revision).toBe(revision + 1);
  await expect(shownTokens(display).getByRole("listitem")).toHaveAttribute("style", /left: 44%/);
  await expect(rowan).toBeFocused();
  await gm.keyboard.press("+");
  await gm.keyboard.press("+");
  await expect(gm.getByRole("button", { name: "Show the whole map" })).toBeVisible();
  await gm.keyboard.press("0");
  await expect(gm.getByRole("button", { name: "Show the whole map" })).toHaveCount(0);
});

test("what is painted waits for the connection", async ({ context }) => {
  const gm = await signedIn(context, someone());
  const { board, open, now } = await editing(gm);
  await open();
  await gm.getByRole("radio", { name: "Fog" }).check();
  await drag(mouseOn(board), [0.4, 0.5], [0.6, 0.5]);
  await context.setOffline(true);
  await expect(reveal(gm)).toBeDisabled();
  await expect(gm.getByRole("button", { name: "Undo" })).toBeEnabled();
  // Nothing new begins now.
  await drag(mouseOn(board), [0.4, 0.8], [0.6, 0.8]);
  await context.setOffline(false);
  await reveal(gm).click();
  await expect(reveal(gm)).toBeDisabled();
  await expect.poll(async () => (await now()).fog.length).toBe(1);
  expect((await now()).fog[0]?.runs.every(({ y }) => Math.abs(y - 0.5) < 0.02)).toBe(true);
});

test("another picture starts the scene anew, after a warning", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const { id, sceneId, board, open, now } = await editing(gm, { revealed: true });
  await tokenAt(gm, sceneId, "Rowan", [0.4, 0.5]);
  await show(gm, id, sceneId);
  const display = await (await device()).newPage();
  await pair(gm, id, display);
  await expect(shownTokens(display).getByRole("listitem")).toHaveCount(1);
  await expect.poll(() => colorsAt(display, [0.5, 0.5])).toEqual(["blue"]);
  await open();
  const more = gm.getByRole("button", { name: "More for this scene" });
  await more.click();
  await gm.getByRole("button", { name: "Another picture" }).click();
  await expect(gm.getByText("The scene starts anew")).toBeVisible();
  await gm.getByLabel("Picture", { exact: true }).setInputFiles(await map(gm, "sand", "forest.png"));
  await gm.getByRole("button", { name: "Use it" }).click();
  await expect(gm.getByRole("dialog")).toHaveCount(0);
  await expect(board.getByRole("button", { name: /^Rowan/ })).toHaveCount(0);
  expect(await now()).toMatchObject({ fog: [], tokens: [] });
  await expect(shownTokens(display).getByRole("listitem")).toHaveCount(0);
  await expect.poll(() => colorsAt(display, [0.5, 0.5])).toEqual(["dark"]);

  // Everything at once, which asks first, and back.
  await more.click();
  await gm.getByRole("button", { name: "Reveal everything" }).click();
  await gm.getByRole("dialog").getByRole("button", { name: "Reveal", exact: true }).click();
  await expect.poll(() => colorsAt(display, [0.02, 0.02], [0.98, 0.98])).toEqual(["sand", "sand"]);
  await more.click();
  await gm.getByRole("button", { name: "Conceal everything" }).click();
  await expect.poll(() => colorsAt(display, [0.02, 0.02], [0.5, 0.5])).toEqual(["dark", "dark"]);
  await expect(shownMap(display)).toBeVisible();

  // The first picture is of no use any more.
  await gm.goto(`/campaigns/${id}/scenes/pictures`);
  const pictures = gm.getByRole("list", { name: "Pictures of the campaign" }).getByRole("listitem");
  await expect(pictures).toHaveCount(2);
  await expect(pictures.filter({ hasText: "Used by a scene" })).toHaveText(/Forest/);
  await gm.getByRole("button", { name: "Delete “Old mill”" }).click();
  await gm.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(pictures).toHaveCount(1);
});
