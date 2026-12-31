import type { Page } from "@playwright/test";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { sheetOf } from "../support/sheet.ts";
import { WIDTHS, HEIGHTS } from "../support/layout.ts";
import { campaign, characterIn, invite, join, note, revisionOf } from "../support/table.ts";
import { api } from "../support/data.ts";
import { trailDocument } from "../support/trail.ts";

// A table that plays: a GM with everyone in sight, and a player with their own.

const row = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name }).first();
const panel = (page: Page, name: string) => page.getByRole("region", { name });

/** Everything that a page asks of the server, without the streams. */
function asked(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/") && !pathname.endsWith("/events"))
      seen.push(`${request.method()} ${pathname}`);
  });
  return seen;
}

for (const width of WIDTHS)
  test(`a GM and a player at one table, ${width} px`, async ({ context, device }) => {
    const viewport = { width, height: HEIGHTS[width] };
    const gm = await signedIn(context, someone());
    await gm.setViewportSize(viewport);
    const player = someone();
    const mika = await signedIn(await device({ viewport }), player);

    // Someone opens the link of an invitation.
    const id = await campaign(gm);
    const token = await invite(gm, id);
    await mika.goto(`/campaigns/join#${token}`);
    await expect(mika.getByRole("heading", { name: "The Ninth Gate" })).toBeVisible();
    expect(mika.url()).not.toContain(token);
    await expectDrawnWell(mika);
    await mika.getByRole("button", { name: "Join" }).click();
    await expect(mika.getByText("You have no character here yet")).toBeVisible();
    await expectDrawnWell(mika);

    const rowan = await characterIn(mika, id, "Rowan");
    await characterIn(gm, id, "Marsh hound");
    await note(gm, id, "What sleeps below", { body: "A wyrm." });

    // The GM's campaign opens on what they need while they play.
    await gm.goto(`/campaigns/${id}`);
    await expect(row(gm, "Rowan")).toContainText("Health");
    await expect(row(gm, "Marsh hound")).toContainText("Health");
    await expectDrawnWell(gm);

    // One tap hurts someone, and only that character is asked for.
    const seen = asked(gm);
    await row(gm, "Marsh hound").getByRole("button", { name: "Health: 1 less" }).click();
    await expect(row(gm, "Marsh hound")).toContainText("11/12");
    await expect(row(gm, "Rowan")).toContainText("12/12");
    await expect.poll(() => seen.filter((what) => what.startsWith("POST"))).toHaveLength(1);

    // A roll shows what it came to, with whose it was.
    await row(gm, "Marsh hound").getByRole("button", { name: "Test Might", exact: true }).click();
    await expect(sheetOf(gm).result("Marsh hound: Test Might")).toBeVisible();
    await expect(panel(gm, "Latest rolls")).toContainText("Marsh hound: Test Might");
    await expectDrawnWell(gm);

    // The player's page follows, and what the GM keeps is not on it.
    await expect(row(mika, "Rowan")).toContainText("Health 12/12");
    await expect(panel(mika, "Latest rolls")).toContainText("Marsh hound: Test Might");
    await expect(mika.getByText("No notes yet")).toBeVisible();
    await expect(mika.locator("body")).not.toContainText("What sleeps below");
    await gm.getByRole("button", { name: "Reveal “What sleeps below” to all players" }).click();
    await expect(gm.getByText("All players see “What sleeps below” now")).toBeVisible();
    await expect(panel(mika, "Notes")).toContainText("What sleeps below");
    await expect(mika.getByRole("status").filter({ hasText: "What sleeps below" })).toBeVisible();
    await expectDrawnWell(mika);
    await gm.getByRole("button", { name: "Undo" }).click();
    await expect(mika.getByText("No notes yet")).toBeVisible();

    // What the player does on the sheet reaches the board.
    await row(mika, "Rowan").getByRole("link").click();
    await mika.getByRole("button", { name: "Health: 1 less" }).click();
    await expect(row(gm, "Rowan")).toContainText("11/12");
    await mika.getByRole("button", { name: "Test Might", exact: true }).click();
    const told = gm.getByRole("status").filter({ hasText: "Rowan: Test Might" });
    await expect(told).toBeVisible();
    await expect(told).toBeHidden({ timeout: 9_000 });

    // Nobody does anything, so nothing is asked.
    seen.length = 0;
    await gm.waitForTimeout(1_000);
    expect(seen).toEqual([]);

    await gm.getByRole("link", { name: "Prepare" }).click();
    await expect(gm.getByRole("link", { name: /^Characters/ }).last()).toContainText(
      "1 player character, 1 other",
    );
    await expectDrawnWell(gm);
    await gm.goto("/campaigns");
    await expect(row(gm, "The Ninth Gate")).toBeVisible();
    await expectDrawnWell(gm);
    expect(rowan).toBeTruthy();
  });

test("a campaign starts from rules that someone chooses", async ({ context }) => {
  const page = await signedIn(context, someone());
  await campaign(page, { title: "Another" });
  await page.goto("/campaigns");
  await page.getByRole("link", { name: "New" }).click();
  await page.getByRole("link", { name: /Winter Trail/ }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Long Nights");
  await expectDrawnWell(page);
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("heading", { name: "Long Nights" })).toBeVisible();
  await expect(page.getByText("Nobody is here yet")).toBeVisible();
  // Going back does not start another one.
  await page.goBack();
  await expect(page.getByRole("heading", { name: "New campaign" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Name" })).toBeHidden();
});

test("two GMs change the same character, also in the same moment", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const ilse = await signedIn(await device(), someone());
  const id = await campaign(gm);
  await join(gm, ilse, id, "co_gm");
  await characterIn(gm, id, "Marsh hound");
  for (const page of [gm, ilse]) await page.goto(`/campaigns/${id}`);
  const hound = (page: Page) => row(page, "Marsh hound");
  const less = (page: Page) => hound(page).getByRole("button", { name: "Health: 1 less" });
  for (let taps = 0; taps < 3; taps += 1) await less(gm).click();
  for (const page of [gm, ilse]) await expect(hound(page)).toContainText("9/12");
  await less(ilse).click();
  for (const page of [gm, ilse]) await expect(hound(page)).toContainText("8/12");

  // The other one is faster while this change is on its way.
  await gm.route(
    "**/adjust",
    async (route) => {
      await less(ilse).click();
      await expect(hound(ilse)).toContainText("7/12");
      await expect(hound(ilse).getByRole("status")).toBeHidden();
      await route.continue();
    },
    { times: 1 },
  );
  await less(gm).click();
  const asks = gm.getByRole("dialog");
  await expect(asks).toContainText("Marsh hound: Health was changed somewhere else");
  await expectDrawnWell(gm);
  await asks.getByRole("button", { name: "Take 1 from 7" }).click();
  for (const page of [gm, ilse]) await expect(hound(page)).toContainText("6/12");
});

test("cards that someone draws are gone for the whole table", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const mika = await signedIn(await device(), someone());
  const id = await campaign(gm);
  await join(gm, mika, id);
  await characterIn(gm, id, "Marsh hound");
  const rowan = await characterIn(mika, id, "Rowan");
  await gm.goto(`/campaigns/${id}`);
  await expect(row(gm, "Marsh hound").getByRole("button", { name: /Draw an omen/ })).toContainText("3 of 3");
  await mika.goto(`/characters/${rowan}`);
  await mika.getByRole("button", { name: /Draw an omen/ }).click();
  await expect(row(gm, "Marsh hound").getByRole("button", { name: /Draw an omen/ })).toContainText("1 of 3");
});

test("the total of a roll at the table goes to a character with two taps", async ({ context }) => {
  const gm = await signedIn(context, someone());
  const id = await campaign(gm);
  await characterIn(gm, id, "Marsh hound");
  await gm.goto(`/campaigns/${id}`);
  await row(gm, "Marsh hound").getByRole("button", { name: "Test Might", exact: true }).click();
  await expect(sheetOf(gm).result("Marsh hound: Test Might")).toBeVisible();
  await row(gm, "Marsh hound")
    .getByRole("button", { name: /^Health 12/ })
    .click();
  const hound = row(gm, "Marsh hound");
  await expect(hound.getByRole("combobox", { name: "Use a roll" })).toContainText("Marsh hound: Test Might");
  await expectDrawnWell(gm);
  await hound.getByRole("button", { name: "Subtract the roll" }).click();
  await expect(hound).not.toContainText("12/12");
});

test("a table without a connection can be read and says so", async ({ context }) => {
  const gm = await signedIn(context, someone());
  const id = await campaign(gm);
  await characterIn(gm, id, "Marsh hound");
  await gm.goto(`/campaigns/${id}`);
  const less = row(gm, "Marsh hound").getByRole("button", { name: "Health: 1 less" });
  await expect(less).toBeEnabled();
  await context.setOffline(true);
  await expect(gm.getByText("There is no connection")).toBeVisible();
  await expect(less).toBeHidden();
  await expect(row(gm, "Marsh hound")).toContainText("12/12");
  await context.setOffline(false);
  await expect(less).toBeEnabled();
  await expect(gm.getByText("There is no connection")).toBeHidden();
});

test("nothing of a campaign is left on the device", async ({ context }) => {
  const gm = await signedIn(context, someone());
  const id = await campaign(gm);
  await characterIn(gm, id, "Marsh hound");
  await note(gm, id, "What sleeps below");
  await gm.goto(`/campaigns/${id}`);
  await expect(row(gm, "Marsh hound")).toContainText("Health");
  await expect(panel(gm, "Notes")).toContainText("What sleeps below");
  const kept = await gm.evaluate(async () => {
    const all: string[] = [JSON.stringify({ ...localStorage })];
    for (const { name = "" } of await indexedDB.databases()) {
      const database = await new Promise<IDBDatabase>((resolve) => {
        const open = indexedDB.open(name);
        open.onsuccess = () => resolve(open.result);
      });
      for (const store of database.objectStoreNames)
        all.push(
          await new Promise<string>((resolve) => {
            const read = database.transaction(store).objectStore(store).getAll();
            read.onsuccess = () => resolve(JSON.stringify(read.result));
          }),
        );
    }
    return all.join();
  });
  expect(kept).not.toContain("Marsh hound");
  expect(kept).not.toContain("What sleeps below");
});

test("someone who is taken out of a campaign does not see it any more", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const mika = await signedIn(await device(), someone());
  const id = await campaign(gm, { document: trailDocument });
  const userId = await join(gm, mika, id);
  await mika.goto(`/campaigns/${id}`);
  await expect(mika.getByText("You have no character here yet")).toBeVisible();
  await api(gm, "DELETE", `/campaigns/${id}/members/${userId}`, {
    ...(await revisionOf(gm, id)),
    idempotencyKey: crypto.randomUUID(),
  });
  await expect(mika.getByText("This campaign is not here")).toBeVisible();
  await mika.getByRole("link", { name: "Go to your campaigns" }).click();
  await expect(mika.getByText("You are in no campaign yet")).toBeVisible();
});
