import type { Page } from "@playwright/test";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { picture } from "../support/data.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { sheetOf } from "../support/sheet.ts";
import { campaign, campaignItem, characterIn, join, propose } from "../support/table.ts";

// What is only in one campaign: GMs make it, and players propose it.

const link = (page: Page, name: string) => page.getByRole("link", { name: new RegExp(`^${name}`) });
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const whoSees = (page: Page) => page.getByRole("combobox", { name: "Who sees it" });
const save = (page: Page) => page.getByRole("button", { name: "Save", exact: true }).click();

for (const width of WIDTHS)
  test(`an item is made for the campaign and goes on a sheet, ${width} px`, async ({ context, device }) => {
    const viewport = { width, height: HEIGHTS[width] };
    const gm = await signedIn(context, someone());
    await gm.setViewportSize(viewport);
    const player = await signedIn(await device({ viewport }), someone());
    const id = await campaign(gm);
    await join(gm, player, id);
    const hero = await characterIn(player, id, "Rowan");
    await player.goto(`/campaigns/${id}/items`);
    await expect(player.getByText("No campaign items yet")).toBeVisible();
    await expectDrawnWell(player);

    // It works like something in the rules, with a value of its own.
    await gm.goto(`/campaigns/${id}/prepare`);
    await link(gm, "Campaign items").click();
    await gm.getByRole("link", { name: "New", exact: true }).click();
    await save(gm);
    await expect(gm.getByText("Give it a name.")).toBeVisible();
    await expect(field(gm, "Name")).toBeFocused();
    await gm.getByRole("combobox", { name: "Works like" }).selectOption("Rope");
    await expect(field(gm, "Name")).toHaveValue("Rope");
    await field(gm, "Name").fill("Bell rope");
    await field(gm, "Description").fill("It rings when nobody pulls it.");
    await whoSees(gm).selectOption("GM only");
    await expectDrawnWell(gm);
    await save(gm);
    await expect(gm.getByRole("heading", { name: "Bell rope" })).toBeVisible();
    await expect(gm.getByText("Item · GM only · Works like Rope")).toBeVisible();
    await expectDrawnWell(gm);

    // Only GMs know of it, until they show it to everyone.
    await gm.goto(`/campaigns/${id}/items/seen-by`);
    await expect(gm.getByText("This player sees no campaign items")).toBeVisible();
    await expect(player.getByText("No campaign items yet")).toBeVisible();
    await gm.getByRole("link", { name: "Back to Campaign items" }).click();
    await link(gm, "Bell rope").click();
    await gm.getByRole("button", { name: "Edit" }).click();
    await whoSees(gm).selectOption("All players");
    await save(gm);
    await expect(gm.getByText("Item · All players · Works like Rope")).toBeVisible();
    await link(player, "Bell rope").click();
    await expect(player.getByText("It rings when nobody pulls it.")).toBeVisible();
    await expect(player.getByRole("button", { name: "Edit" })).toBeHidden();
    await expectDrawnWell(player);

    // It goes on a sheet, and stays there when the campaign loses it.
    const sheet = sheetOf(player);
    await sheet.open(hero);
    await player.getByRole("button", { name: "Add to Gear" }).click();
    await sheet.dialog.getByRole("button", { name: /^Bell rope/ }).click();
    await sheet.dialog.getByRole("button", { name: "Add", exact: true }).click();
    await sheet.saved();
    await expect(player.getByRole("button", { name: /^Bell rope/ })).toBeVisible();
    await player.goto(`/campaigns/${id}/items`);
    await gm.getByRole("button", { name: "More" }).click();
    await gm.getByRole("button", { name: "Archive" }).click();
    await expect(gm.getByText("“Bell rope” is archived")).toBeVisible();
    await expect(player.getByText("No campaign items yet")).toBeVisible();
    await gm.getByText("Archived items").click();
    await expect(gm.getByRole("button", { name: "Recover “Bell rope”" })).toBeVisible();
    await expectDrawnWell(gm);
    await sheet.open(hero);
    await expect(player.getByRole("button", { name: /^Bell rope/ })).toBeVisible();
    await gm.getByRole("button", { name: "Recover", exact: true }).click();
    await expect(gm.getByText("“Bell rope” is back")).toBeVisible();
    await expect(link(gm, "Bell rope")).toBeVisible();
  });

for (const width of WIDTHS)
  test(`a player proposes an item and a GM decides, ${width} px`, async ({ context, device }) => {
    const viewport = { width, height: HEIGHTS[width] };
    const gm = await signedIn(context, someone());
    await gm.setViewportSize(viewport);
    const player = await signedIn(await device({ viewport }), someone());
    const id = await campaign(gm);
    await join(gm, player, id);
    await gm.goto(`/campaigns/${id}/proposals`);
    await expect(gm.getByText("Nothing waits for you")).toBeVisible();
    await expectDrawnWell(gm);

    await player.goto(`/campaigns/${id}/items`);
    await player.getByRole("link", { name: "Propose an item" }).click();
    await field(player, "Name").fill("Eel cloak");
    await field(player, "Description").fill("Warm, and it smells.");
    await expectDrawnWell(player);
    await player.getByRole("button", { name: "Send" }).click();
    await expect(player.getByText("Sent to your GM")).toBeVisible();
    await player.getByRole("button", { name: "Add a picture" }).click();
    await player.getByLabel("Picture from this device").setInputFiles(await picture(gm, 64, 64));
    await player.getByLabel("What the picture shows").fill("A cloak of wet leather");
    await player.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(player.getByRole("img", { name: "A cloak of wet leather" })).toBeVisible();
    await expectDrawnWell(player);

    // The GM sees it as it is sent, and with its picture.
    await link(gm, "Eel cloak").click();
    await expect(gm.getByRole("img", { name: "A cloak of wet leather" })).toBeVisible();
    await expectDrawnWell(gm);
    await gm.getByRole("button", { name: "Approve" }).click();
    await expect(gm.getByText("It is a campaign item now.")).toBeVisible();
    await expect(player.getByText("Approved")).toBeVisible();
    await expect(player.getByRole("button", { name: "Change picture" })).toBeHidden();
    await player.getByRole("link", { name: "Open the item" }).click();
    await expect(player.getByRole("heading", { name: "Eel cloak" })).toBeVisible();
    await expect(player.getByRole("img", { name: "A cloak of wet leather" })).toBeVisible();

    // Another one is rejected, and the player reads why.
    await propose(player, id, "A second sun");
    await gm.goto(`/campaigns/${id}/proposals`);
    await link(gm, "A second sun").click();
    await gm.getByRole("button", { name: "Reject" }).click();
    await gm.getByRole("textbox", { name: "Reason" }).fill("One is enough.");
    await expectDrawnWell(gm);
    await gm.getByRole("dialog").getByRole("button", { name: "Reject" }).click();
    await expect(gm.getByText("Rejected")).toBeVisible();
    await player.goto(`/campaigns/${id}/proposals`);
    await expect(player.getByRole("list", { name: "Your proposals" }).getByRole("listitem")).toHaveCount(2);
    await expectDrawnWell(player);
    await link(player, "A second sun").click();
    await expect(player.getByText("One is enough.")).toBeVisible();
  });

test("an item for one player, with a picture that goes with it", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const [mika, noor] = await Promise.all([
    device().then((other) => signedIn(other, someone())),
    device().then((other) => signedIn(other, someone())),
  ]);
  const id = await campaign(gm);
  const heir = await join(gm, mika, id);
  await join(gm, noor, id);
  const item = await campaignItem(gm, id, "Sealed ring", { audience: "gm_only" });
  await Promise.all([mika, noor].map((page) => page.goto(`/campaigns/${id}/items`)));
  await gm.goto(`/campaigns/${id}/items/${item}`);
  await gm.getByRole("button", { name: "Add a picture" }).click();
  await gm.getByLabel("Picture from this device").setInputFiles(await picture(gm, 64, 64));
  await gm.getByLabel("What the picture shows").fill("A ring with a seal");
  await gm.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  const ring = gm.getByRole("img", { name: "A ring with a seal" });
  await expect(ring).toBeVisible();
  await gm.getByRole("button", { name: "Edit" }).click();
  await whoSees(gm).selectOption("Selected players");
  await save(gm);
  await expect(gm.getByText("Choose at least one player.")).toBeVisible();
  const { name } = (
    await gm.evaluate(async (at) => (await (await fetch(at)).json()) as { people: Someone[] }, overview(id))
  ).people.find(({ userId }) => userId === heir) as Someone;
  await gm.getByRole("checkbox", { name }).click();
  await save(gm);
  await expect(gm.getByText(`Item · Selected players: ${name}`)).toBeVisible();
  await link(mika, "Sealed ring").click();
  await expect(mika.getByRole("img", { name: "A ring with a seal" })).toBeVisible();
  await expect(mika.locator("body")).not.toContainText("Selected players");
  await expect(noor.getByText("No campaign items yet")).toBeVisible();

  // It is taken back while they look at it, and its picture with it.
  await gm.getByRole("button", { name: "Edit" }).click();
  await whoSees(gm).selectOption("GM only");
  await save(gm);
  await expect(mika.getByText("This item is not here")).toBeVisible();
  const src = (await ring.getAttribute("src")) as string;
  expect(await mika.evaluate(async (at) => (await fetch(at)).status, src)).toBe(404);
});
type Someone = { userId: string; name: string };
const overview = (id: string) => `/api/v1/campaigns/${id}/overview`;

test("two GMs change an item, and nothing gets lost", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const other = await signedIn(await device(), someone());
  const id = await campaign(gm);
  await join(gm, other, id, "co_gm");
  const item = await campaignItem(gm, id, "Old key");
  await Promise.all([gm, other].map((page) => page.goto(`/campaigns/${id}/items/${item}`)));
  await gm.getByRole("button", { name: "Edit" }).click();
  await field(gm, "Notes").fill("It opens the ninth gate.");
  await other.getByRole("button", { name: "Edit" }).click();
  await field(other, "Name").fill("Rusty key");
  await save(other);
  await expect(gm.getByText("Someone changed this item while you wrote")).toBeVisible();
  await expect(gm.getByText("It is called “Rusty key” now.")).toBeVisible();
  await expect(gm.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await expectDrawnWell(gm);
  await gm.getByRole("button", { name: "Go on with theirs" }).click();
  await expect(field(gm, "Name")).toHaveValue("Rusty key");
  await field(gm, "Notes").fill("It opens the ninth gate.");

  // What is not saved is still there when they come back.
  await gm.getByRole("link", { name: "Back to Campaign items" }).click();
  await link(gm, "Rusty key").click();
  await expect(field(gm, "Notes")).toHaveValue("It opens the ninth gate.");
  await save(gm);
  await expect(other.getByText("It opens the ninth gate.")).toBeVisible();
  await expect(other.getByRole("heading", { name: "Rusty key" })).toBeVisible();
});
