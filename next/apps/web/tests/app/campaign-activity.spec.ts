import type { Page } from "@playwright/test";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { sheetOf } from "../support/sheet.ts";
import { campaign, campaignItem, characterIn, join, note } from "../support/table.ts";

// What happens at a table, for the others: at once on a sheet, and later in the activity.

const history = (page: Page) => page.getByRole("list", { name: "Activity" }).getByRole("listitem");
const told = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

for (const width of WIDTHS)
  test(`the activity tells each person what they may see, ${width} px`, async ({ context, device }) => {
    const viewport = { width, height: HEIGHTS[width] };
    const gm = await signedIn(context, someone());
    await gm.setViewportSize(viewport);
    const player = someone();
    const mika = await signedIn(await device({ viewport }), player);
    const id = await campaign(gm);
    await join(gm, mika, id);
    const rowan = await characterIn(mika, id, "Rowan");
    await note(gm, id, "The miller's letter", { audience: "all_players", body: "Come at dusk." });
    await note(gm, id, "What sleeps below");
    await campaignItem(gm, id, "Old lantern", { audience: "all_players" });

    await gm.goto(`/campaigns/${id}`);
    await gm.getByRole("link", { name: "Prepare" }).click();
    await gm
      .getByRole("link", { name: /^Activity/ })
      .last()
      .click();
    await expect(gm.getByRole("heading", { level: 1, name: "Activity" })).toBeVisible();
    await expect(history(gm)).toHaveCount(3);
    await expect(history(gm).first()).toContainText("New campaign item");
    await expectDrawnWell(gm);

    // A roll is listed as soon as it is made, and opens with its dice.
    await sheetOf(mika).open(rowan);
    await sheetOf(mika).button("Test Might").click();
    await expect(history(gm).first()).toContainText("Rowan: Test Might");
    await history(gm).first().getByRole("button").click();
    await expect(gm.getByRole("dialog")).toContainText("Test Might");
    await expectDrawnWell(gm);
    await gm.keyboard.press("Escape");

    // The player gets to it from the campaign, without what the GM keeps.
    await mika.goto(`/campaigns/${id}`);
    await mika
      .getByRole("link", { name: /^Activity/ })
      .last()
      .click();
    await expect(history(mika)).toHaveCount(3);
    await expect(mika.locator("body")).not.toContainText("What sleeps below");
    await expectDrawnWell(mika);
    await mika.getByRole("link", { name: "Note “The miller's letter” written" }).click();
    await expect(mika.getByText("Come at dusk.")).toBeVisible();
  });

test("a sheet tells for a moment what the others at the table do", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const mika = await signedIn(await device(), someone());
  const id = await campaign(gm);
  await join(gm, mika, id);
  const rowan = await characterIn(mika, id, "Rowan");
  await characterIn(gm, id, "Marsh hound");
  await note(gm, id, "What sleeps below", { body: "A wyrm." });

  const sheet = sheetOf(mika);
  const seen: string[] = [];
  mika.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/")) seen.push(pathname);
  });
  const reads = () => seen.filter((path) => path.endsWith(`/campaigns/${id}/activity`)).length;
  await sheet.open(rowan);
  await expect(sheet.less("Health")).toBeEnabled();
  await gm.goto(`/campaigns/${id}`);
  const hound = gm.getByRole("listitem").filter({ hasText: "Marsh hound" }).first();
  await expect(hound).toContainText("Health");
  // The sheet opens without asking for what happened before.
  expect(reads()).toBe(0);

  await hound.getByRole("button", { name: "Test Might", exact: true }).click();
  await expect(told(mika, "Marsh hound: Test Might")).toBeVisible();
  await expect(told(mika, "Marsh hound: Test Might")).toBeHidden({ timeout: 9_000 });
  await gm.getByRole("button", { name: "Reveal “What sleeps below” to all players" }).click();
  await expect(told(mika, "What sleeps below")).toBeVisible();

  // Nobody is told of their own roll.
  const before = reads();
  await sheet.button("Test Might").click();
  await expect(sheet.result("Test Might")).toBeVisible();
  await expect(told(gm, "Rowan: Test Might")).toBeVisible();
  await expect(told(mika, "Rowan: Test Might")).toBeHidden();
  expect(reads()).toBe(before);
});

test("what happened long ago is read when someone asks for it", async ({ context }) => {
  const gm = await signedIn(context, someone());
  const id = await campaign(gm);
  for (let written = 0; written < 52; written += 1) await note(gm, id, `Night ${written}`);
  await gm.goto(`/campaigns/${id}/activity`);
  await expect(history(gm)).toHaveCount(50);
  await gm.getByRole("button", { name: "Show earlier" }).click();
  await expect(history(gm)).toHaveCount(52);
  await expect(history(gm).last()).toContainText("Night 0");
  await expect(gm.getByRole("button", { name: "Show earlier" })).toBeHidden();
});
