import type { Page } from "@playwright/test";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { api, characterOn, extend, publish } from "../support/data.ts";
import { HEIGHTS } from "../support/layout.ts";
import { sheetOf } from "../support/sheet.ts";
import {
  campaign,
  campaignItem,
  characterIn,
  invite,
  join,
  openToAll,
  revisionOf,
} from "../support/table.ts";
import { trailDocument } from "../support/trail.ts";

// What several people do over an evening and longer, and what is left when they go.

const PHONE = { width: 360, height: HEIGHTS[360] };
const row = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name }).first();
const party = (page: Page) => page.getByRole("list", { name: "Party" }).getByRole("listitem");
const history = (page: Page) => page.getByRole("list", { name: "Activity" }).getByRole("listitem");
const rulesNow = (page: Page) => page.getByText(/^Now: /);

/** A system that everyone finds, also the other tests, so it has a name of its own. */
const openRules = (name: string) => ({
  ...trailDocument,
  metadata: { ...trailDocument.metadata, name },
});

test("five players come to a table with their phones and play", async ({ context, device }) => {
  test.slow();
  const gm = await signedIn(context, someone());
  const names = ["Ash", "Birch", "Cedar", "Elder", "Fir"];
  const players = await Promise.all(
    names.map(async (name) => ({ name, page: await signedIn(await device({ viewport: PHONE }), someone()) })),
  );
  const id = await campaign(gm);
  const links: string[] = [];
  for (const _ of players) links.push(await invite(gm, id));
  await gm.goto(`/campaigns/${id}`);
  await expect(gm.getByText("Nobody is here yet")).toBeVisible();

  // Everyone joins and makes a character at the same time.
  await Promise.all(
    players.map(async ({ name, page }, index) => {
      await page.goto(`/campaigns/join#${links[index]}`);
      await page.getByRole("button", { name: "Join" }).click();
      await page.getByRole("link", { name: "New" }).first().click();
      await page.getByRole("textbox", { name: "Name" }).fill(name);
      await page.getByRole("button", { name: "Create" }).click();
      await expect(page.getByRole("heading", { name })).toBeVisible();
      await page.getByRole("button", { name: "Test Might", exact: true }).click();
      await expect(sheetOf(page).result("Test Might")).toBeVisible();
    }),
  );
  await expect(party(gm).getByRole("link")).toHaveText(names.map((name) => new RegExp(`^.?${name}`)));

  // The GM hurts each of them, and each sheet says so.
  await expectDrawnWell(gm);
  for (const { name, page } of players) {
    await row(gm, name).getByRole("button", { name: "Health: 1 less" }).click();
    await sheetOf(page).shows("Health", "11/12");
  }
  await gm.goto(`/campaigns/${id}/activity`);
  await expect(history(gm)).toHaveCount(5);
  for (const { name } of players) await expect(history(gm).filter({ hasText: name })).toHaveCount(1);
});

test("an extension comes with a character, and goes when nobody uses it", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const mika = await signedIn(await device(), someone());
  const versionId = await publish(gm, openRules("Roads with Snow"));
  const { campaignId: id } = await api<{ campaignId: string }>(gm, "POST", "/campaigns", {
    title: "The Ninth Gate",
    systemVersionId: versionId,
    idempotencyKey: crypto.randomUUID(),
  });
  await openToAll(gm, id);
  await join(gm, mika, id);
  const { systemId } = await api<{ systemId: string }>(
    mika,
    "GET",
    `/characters/creation-options?systemVersionId=${versionId}`,
  );
  const extensionId = await extend(gm, { systemId, versionId, name: "Deep Snow", item: "Snowshoes" });
  await api(gm, "PUT", `/systems/${extensionId}/sharing`, { access: "public" });

  // A player has a character with the extension, and brings it in.
  const rowan = await characterOn(mika, versionId);
  await mika.goto(`/characters/${rowan}/rules`);
  await mika.getByRole("button", { name: /^Add Deep Snow 1.0.0/ }).click();
  await mika.getByRole("button", { name: "Add it" }).click();
  await expect(mika.getByText("Roads with Snow 1.0.0 · Deep Snow 1.0.0")).toBeVisible();
  await mika.goto(`/campaigns/${id}/characters/bring-in`);
  await mika.getByRole("button", { name: "Bring in Rowan" }).click();
  await mika.getByRole("dialog").getByRole("button", { name: "Bring in" }).click();
  await expect(row(mika, "Rowan")).toBeVisible();
  await gm.goto(`/campaigns/${id}/rules`);
  await expect(rulesNow(gm)).toHaveText("Now: Roads with Snow 1.0.0 · Deep Snow 1.0.0");

  // Everyone at the table can use what is in it now.
  const hound = await characterIn(gm, id, "Marsh hound");
  const sheet = sheetOf(gm);
  await sheet.open(hound);
  await sheet.button("Add to Gear").click();
  await sheet.dialog.getByRole("button", { name: "Snowshoes" }).click();
  await sheet.dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(gm.getByRole("button", { name: /^Snowshoes/ })).toBeVisible();
  await sheet.saved();

  await gm.goto(`/campaigns/${id}/rules`);
  await gm.getByRole("button", { name: /^Take out Deep Snow/ }).click();
  await expect(gm.getByRole("dialog")).toContainText("Not everyone fits these rules");
  await expect(gm.getByRole("dialog")).toContainText("Marsh hound");
  await expect(gm.getByRole("button", { name: "Take it out" })).toBeHidden();
  await expectDrawnWell(gm);
  await sheet.open(hound);
  await gm.getByRole("button", { name: /^Snowshoes/ }).click();
  await sheet.dialog.getByRole("button", { name: "Remove" }).click();
  await sheet.dialog.getByRole("button", { name: "Remove" }).last().click();
  await expect(gm.getByRole("button", { name: /^Snowshoes/ })).toBeHidden();
  await sheet.saved();
  await gm.goto(`/campaigns/${id}/rules`);
  await gm.getByRole("button", { name: /^Take out Deep Snow/ }).click();
  await gm.getByRole("button", { name: "Take it out" }).click();
  await expect(rulesNow(gm)).toHaveText("Now: Roads with Snow 1.0.0");
  await gm.goto(`/campaigns/${id}/activity`);
  await expect(history(gm).filter({ hasText: "Went back to the rules before" })).toHaveCount(1);
});

test("what a campaign gave stays with a character that leaves", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const mika = await signedIn(await device(), someone());
  const id = await campaign(gm, { document: openRules("Roads out of Here") });
  const userId = await join(gm, mika, id);
  const rowan = await characterOn(mika, await openToAll(gm, id));
  await mika.goto(`/campaigns/${id}/characters/bring-in`);
  await mika.getByRole("button", { name: "Bring in Rowan" }).click();
  await mika.getByRole("dialog").getByRole("button", { name: "Bring in" }).click();
  await expect(row(mika, "Rowan")).toBeVisible();

  // An item of the campaign that works like one of the rules, with a value of its own.
  await gm.goto(`/campaigns/${id}/items/new`);
  await gm.getByRole("combobox", { name: "Works like" }).selectOption("Ash spear");
  await gm.getByRole("textbox", { name: "Name", exact: true }).fill("Captain's spear");
  await gm.getByRole("button", { name: "Save", exact: true }).click();
  await expect(gm.getByRole("heading", { name: "Captain's spear" })).toBeVisible();
  const sheet = sheetOf(mika);
  await sheet.open(rowan);
  await sheet.button("Add to Gear").click();
  await sheet.dialog.getByRole("button", { name: /^Captain's spear/ }).click();
  await sheet.dialog.getByRole("button", { name: "Add", exact: true }).click();
  await sheet.saved();
  const gear = mika.getByRole("list", { name: "Gear" });
  await gear.getByRole("button", { name: "Strike", exact: true }).click();
  await expect(sheet.result("Captain's spear: Strike")).toBeVisible();

  await api(gm, "DELETE", `/campaigns/${id}/members/${userId}`, {
    ...(await revisionOf(gm, id)),
    idempotencyKey: crypto.randomUUID(),
  });
  // Still theirs, with the item and what it can do, and without what else the campaign has.
  await mika.goto("/characters");
  await mika.getByRole("link", { name: /^Rowan/ }).click();
  await expect(gear).toContainText("Captain's spear");
  await gear.getByRole("button", { name: "Strike", exact: true }).click();
  await expect(sheet.result("Captain's spear: Strike")).toBeVisible();
  await sheet.button("Add to Gear").click();
  await expect(sheet.dialog.getByRole("button", { name: "Ash spear" })).toBeVisible();
  await expect(sheet.dialog.getByRole("button", { name: /^Captain's spear/ })).toBeHidden();
});

test("an item that is gone when someone takes it is not put on the sheet", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const mika = await signedIn(await device(), someone());
  const id = await campaign(gm);
  await join(gm, mika, id);
  const item = await campaignItem(gm, id, "Old lantern");
  const rowan = await characterIn(mika, id, "Rowan");
  const sheet = sheetOf(mika);
  await sheet.open(rowan);
  await sheet.button("Add to Gear").click();
  await sheet.dialog.getByRole("button", { name: /^Old lantern/ }).click();
  await api(gm, "POST", `/campaigns/${id}/item-templates/${item}/archive`, {
    expectedTemplateRevision: 1,
    idempotencyKey: crypto.randomUUID(),
  });
  await sheet.dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(sheet.dialog.getByRole("heading")).toHaveText("Old lantern could not be added");
  await expectDrawnWell(mika);
  await sheet.dialog.getByRole("button", { name: "Forget it" }).click();
  await sheet.saved();
  await mika.reload();
  await sheet.saved();
  await expect(mika.getByText("Old lantern")).toBeHidden();
});

test("what was sent and never answered is there once", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const mika = await signedIn(await device(), someone());
  const id = await campaign(gm);
  await join(gm, mika, id);
  /** Does what is asked for the first time, and loses the answer. */
  const loseFirst = async (page: Page, path: string) => {
    let lost = false;
    await page.route(`**${path}`, async (route) => {
      if (lost || route.request().method() !== "POST") return route.fallback();
      lost = true;
      await route.fetch();
      await route.abort();
    });
  };

  await loseFirst(gm, `/campaigns/${id}/content`);
  await gm.goto(`/campaigns/${id}/notes/new`);
  await gm.getByRole("textbox", { name: "Title" }).fill("The bridge");
  await gm.getByRole("button", { name: "Save" }).click();
  await expect(gm.getByRole("alert")).toBeVisible();
  await expect(gm.getByRole("textbox", { name: "Title" })).toHaveValue("The bridge");
  await gm.getByRole("button", { name: "Save" }).click();
  await expect(gm.getByRole("heading", { name: "The bridge" })).toBeVisible();
  const { content } = await api<{ content: object[] }>(gm, "GET", `/campaigns/${id}/content`);
  expect(content).toHaveLength(1);

  await loseFirst(mika, `/campaigns/${id}/item-proposals`);
  await mika.goto(`/campaigns/${id}/proposals/new`);
  await mika.getByRole("textbox", { name: "Name", exact: true }).fill("Skates");
  await mika.getByRole("button", { name: "Send" }).click();
  await expect(mika.getByRole("alert")).toBeVisible();
  await mika.getByRole("button", { name: "Send" }).click();
  await expect(mika.getByRole("heading", { name: "Skates" })).toBeVisible();
  const { proposals } = await api<{ proposals: object[] }>(gm, "GET", `/campaigns/${id}/item-proposals`);
  expect(proposals).toHaveLength(1);
});

test("a sheet that a browser cannot keep follows the GM, until its player is taken out", async ({
  context,
  device,
}) => {
  const gm = await signedIn(context, someone());
  const phone = await device({ viewport: PHONE });
  await phone.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "locks", { get: () => undefined });
    IDBFactory.prototype.open = () => {
      throw new DOMException("Not here.", "InvalidStateError");
    };
  });
  const mika = await signedIn(phone, someone());
  const id = await campaign(gm);
  const userId = await join(gm, mika, id);
  const rowan = await characterIn(gm, id, "Rowan", { controllerUserIds: [userId] });
  const sent: string[] = [];
  mika.on("request", (request) => {
    if (request.method() !== "GET" && request.url().includes("/characters/")) sent.push(request.url());
  });
  const named = async (name: string) => {
    const { revision } = await api<{ revision: number }>(gm, "GET", `/characters/${rowan}`);
    await api(gm, "PATCH", `/characters/${rowan}`, {
      command: "rename",
      name,
      expectedRevision: revision,
      idempotencyKey: crypto.randomUUID(),
    });
  };
  await sheetOf(mika).open(rowan);
  await expect(mika.getByText("Changes cannot be saved on this device")).toBeVisible();
  await named("Rowan the Grey");
  await expect(mika.getByRole("heading", { name: "Rowan the Grey" })).toBeVisible();

  // What changes while there is no connection is there when it is back.
  await phone.setOffline(true);
  await expect(mika.getByText("You are offline")).toBeVisible();
  await named("Rowan the White");
  await phone.setOffline(false);
  await expect(mika.getByRole("heading", { name: "Rowan the White" })).toBeVisible();

  await api(gm, "DELETE", `/campaigns/${id}/members/${userId}`, {
    ...(await revisionOf(gm, id)),
    idempotencyKey: crypto.randomUUID(),
  });
  await expect(mika.getByRole("heading", { name: "Rowan the White" })).toBeHidden();
  await expect(mika.locator("body")).not.toContainText("Rowan");
  expect(sent).toEqual([]);
});
