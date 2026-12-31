import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { picture } from "../support/data.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import {
  colorsAt,
  drag,
  editorMap,
  fingerOn,
  map,
  mouseOn,
  pointOn,
  sceneNow,
  shownMap,
  shownTokens,
} from "../support/scenes.ts";
import { campaign } from "../support/table.ts";

// From a picture on someone's device to what the players see on a screen at the table.

for (const width of WIDTHS) {
  test(`a GM uncovers a map on a display, at ${width} px`, async ({ context, device }) => {
    test.setTimeout(40_000);
    const gm = await signedIn(context, someone());
    const screen = { width, height: HEIGHTS[width] };
    await gm.setViewportSize(screen);
    const id = await campaign(gm);
    const display = await (await device({ viewport: screen })).newPage();

    await gm.goto(`/campaigns/${id}`);
    await gm.getByRole("link", { name: "Prepare" }).click();
    await gm.getByRole("link", { name: /^Scenes/ }).click();
    await expect(gm.getByText("No scenes yet")).toBeVisible();
    await expectDrawnWell(gm);
    await gm.getByRole("link", { name: "New scene" }).click();
    await gm.getByLabel("Picture", { exact: true }).setInputFiles(await map(gm, "blue"));
    await expect(gm.getByRole("textbox", { name: "Name" })).toHaveValue("The old mill");
    await expectDrawnWell(gm);
    await gm.getByRole("button", { name: "Make the scene" }).click();
    await expect(gm.getByRole("heading", { name: "The old mill" })).toBeVisible();
    await expect(gm.getByText("Not on the displays")).toBeVisible();
    const sceneId = new URL(gm.url()).pathname.split("/").at(-1) ?? "";
    const board = editorMap(gm, "The old mill");
    await expect(gm.getByText("No tokens yet")).toBeVisible();
    await expectDrawnWell(gm);
    await gm.getByRole("button", { name: "Show “The old mill” on the displays" }).click();
    await expect(gm.getByText("On the displays", { exact: true })).toBeVisible();

    await display.goto("/display");
    await expect(display.getByRole("heading", { name: "Show scenes on this screen" })).toBeVisible();
    await expectDrawnWell(display);
    await gm.getByRole("link", { name: "Back to Scenes" }).click();
    await gm.getByRole("link", { name: /^Displays/ }).click();
    await expect(gm.getByText("No display is connected")).toBeVisible();
    await gm.getByRole("button", { name: "Make a code" }).click();
    const code = await gm.getByRole("img", { name: /^Display code/ }).textContent();
    await expectDrawnWell(gm);
    // Typed as it is read, with the space.
    await display.getByRole("textbox", { name: "Display code" }).fill((code ?? "").toLowerCase());
    await display.getByRole("button", { name: "Connect" }).click();
    await expect(gm.getByText("The display is connected")).toBeVisible();
    await expect(gm.getByRole("list", { name: "Connected displays" }).getByRole("listitem")).toHaveCount(1);
    await expectDrawnWell(gm);
    await expect(shownMap(display)).toBeVisible();
    expect(await colorsAt(display, [0.25, 0.5], [0.5, 0.5], [0.75, 0.5])).toEqual(["dark", "dark", "dark"]);

    // Fog: painting shows nobody anything, and can be taken back.
    await gm.getByRole("link", { name: "The old mill" }).click();
    await gm.getByRole("radio", { name: "Fog" }).check();
    const hand = width === 1280 ? mouseOn(board) : fingerOn(board);
    const reveal = gm.getByRole("button", { name: "Reveal", exact: true });
    await drag(hand, [0.25, 0.5], [0.75, 0.5]);
    await expect(reveal).toBeEnabled();
    await expectDrawnWell(gm);
    await gm.getByRole("button", { name: "Undo" }).click();
    await expect(reveal).toBeDisabled();
    await drag(hand, [0.25, 0.5], [0.75, 0.5]);
    expect((await sceneNow(gm, sceneId)).fog).toEqual([]);
    expect(await colorsAt(display, [0.5, 0.5])).toEqual(["dark"]);
    await reveal.click();
    await expect
      .poll(() => colorsAt(display, [0.25, 0.5], [0.5, 0.5], [0.75, 0.5], [0.5, 0.2]))
      .toEqual(["blue", "blue", "blue", "dark"]);
    const [stroke] = (await sceneNow(gm, sceneId)).fog;
    expect(stroke?.runs[0]).toMatchObject({ x: expect.closeTo(0.25, 2), y: expect.closeTo(0.5, 2) });
    expect(stroke?.runs.at(-1)).toMatchObject({ x: expect.closeTo(0.75, 1), y: expect.closeTo(0.5, 2) });
    await expect(reveal).toBeDisabled();
    await drag(hand, [0.75, 0.5], [0.76, 0.5]);
    await gm.getByRole("button", { name: "Conceal", exact: true }).click();
    await expect.poll(() => colorsAt(display, [0.5, 0.5], [0.75, 0.5])).toEqual(["blue", "dark"]);

    // A token with a picture, placed with a tap.
    await gm.getByRole("radio", { name: "Tokens" }).check();
    await gm.getByRole("button", { name: "Add a token" }).click();
    const dialog = gm.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Name" }).fill("Rowan");
    await dialog.getByRole("combobox", { name: "Picture" }).selectOption("A new one from this device");
    await dialog.getByLabel("Picture from this device").setInputFiles(await picture(gm, 60, 100));
    await expect(dialog.locator("img")).toBeVisible();
    await expectDrawnWell(gm);
    await dialog.getByRole("button", { name: "Choose the place" }).click();
    await gm.getByRole("slider", { name: "Size" }).fill("20");
    await expectDrawnWell(gm);
    const at = await pointOn(board, [0.4, 0.5]);
    if (width === 1280) await gm.mouse.click(at.x, at.y);
    else await drag(hand, [0.4, 0.5], [0.4, 0.5]);
    const rowan = board.getByRole("button", { name: "Rowan, players see it" });
    await expect(rowan).toBeVisible();
    await expect(shownTokens(display).getByRole("listitem")).toHaveText(["Rowan"]);
    await expect(shownTokens(display).locator("img")).toBeVisible();
    const [token] = (await sceneNow(gm, sceneId)).tokens;
    expect(token).toMatchObject({ x: expect.closeTo(0.4, 2), y: expect.closeTo(0.5, 2), size: 0.2 });
    // As large as it was made, on a map of any size.
    const [face, whole] = await Promise.all([
      shownTokens(display).getByRole("listitem").boundingBox(),
      shownMap(display).boundingBox(),
    ]);
    expect((face?.width ?? 0) / (whole?.width ?? 1)).toBeCloseTo(0.2, 2);

    // Under the fog it is gone for the players.
    await drag(hand, [0.4, 0.5], [0.75, 0.5]);
    await expect(board.getByRole("button", { name: "Rowan, under the fog" })).toBeVisible();
    await expect(shownTokens(display).getByRole("listitem")).toHaveCount(0);
    await gm
      .getByRole("list", { name: "Tokens" })
      .last()
      .getByRole("button", { name: /^Rowan/ })
      .click();
    await expect(gm.getByRole("button", { name: "Move Rowan left" })).toBeVisible();
    await expectDrawnWell(gm);
    await expectDrawnWell(display);

    // What the players see is on the session page too.
    await gm.goto(`/campaigns/${id}`);
    const section = gm.getByRole("region", { name: "Scene" });
    await expect(section.getByText("On the displays")).toBeVisible();
    await expect(section.getByRole("img", { name: "The old mill" })).toBeVisible();
    await expect(gm.getByRole("link", { name: "Displays: 1 connected" })).toBeVisible();
    await expectDrawnWell(gm);
    await section.getByRole("link", { name: "Open The old mill" }).click();
    await expect(board).toBeVisible();
  });
}
