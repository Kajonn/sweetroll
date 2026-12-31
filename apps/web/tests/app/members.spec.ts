import type { Page } from "@playwright/test";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { campaign, characterIn, invite, join } from "../support/table.ts";

// Who is in a campaign, how they come in and how they go.

const row = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name }).first();
const choose = async (page: Page, name: string, what: string) => {
  await page.getByRole("button", { name: `More for ${name}` }).click();
  await page.getByRole("button", { name: what, exact: true }).click();
};

for (const width of WIDTHS)
  test(`the owner lets people in and changes what they are, ${width} px`, async ({ context, device }) => {
    const viewport = { width, height: HEIGHTS[width] };
    const sanna = someone();
    const mikaIs = someone();
    const gm = await signedIn(context, sanna);
    await gm.setViewportSize(viewport);
    const mika = await signedIn(await device({ viewport }), mikaIs);
    const id = await campaign(gm);

    await gm.goto(`/campaigns/${id}/members`);
    await expect(row(gm, sanna.name)).toContainText("GM");
    await expect(gm.getByRole("button", { name: "Leave the campaign" })).toBeHidden();
    await gm.getByRole("link", { name: "Invite someone" }).click();
    await expect(gm.getByText("Nobody has a link that works")).toBeVisible();
    await gm.getByRole("combobox", { name: "The link works for" }).selectOption("1 day");
    await gm.getByRole("button", { name: "Make the link" }).click();
    const first = await gm.getByRole("textbox", { name: "The link" }).inputValue();
    await expect(row(gm, "For a player")).toBeVisible();
    await expectDrawnWell(gm);

    // A new link takes the place of the first one.
    await gm.getByRole("button", { name: /^More for the invitation/ }).click();
    await gm.getByRole("button", { name: "New link" }).click();
    await expect(gm.getByRole("textbox", { name: "The link" })).not.toHaveValue(first);
    const link = await gm.getByRole("textbox", { name: "The link" }).inputValue();
    await mika.goto(first);
    await expect(mika.getByText("Ask your GM for a new link.")).toBeVisible();
    await mika.goto(link);
    await mika.reload();
    await mika.goto("/campaigns");
    await mika.goto(link);
    await mika.getByRole("button", { name: "Join" }).click();
    await expect(mika.getByRole("heading", { name: "The Ninth Gate" })).toBeVisible();
    await gm.getByText("Earlier invitations").click();
    await expect(gm.getByText(/^Accepted · /)).toBeVisible();

    // What someone is, changes what they see at once.
    await gm.getByRole("link", { name: "Back to Members" }).click();
    await expect(row(gm, mikaIs.name)).toContainText("Player");
    await expect(mika.getByRole("heading", { name: "Your characters" })).toBeVisible();
    await choose(gm, mikaIs.name, "Make co-GM");
    await expect(row(gm, mikaIs.name)).toContainText("Co-GM");
    await expect(mika.getByRole("link", { name: "Prepare" })).toBeVisible();
    await mika.getByRole("link", { name: "Prepare" }).click();
    await expect(mika.getByRole("link", { name: /^Members/ })).toBeVisible();
    await choose(gm, mikaIs.name, "Make player");
    await expect(mika.getByRole("heading", { name: "Your characters" })).toBeVisible();
    await expectDrawnWell(gm);

    // And someone who is taken out sees nothing.
    await choose(gm, mikaIs.name, "Remove");
    await expect(gm.getByRole("dialog")).toContainText(/^Remove \w+ from the campaign\?/);
    await expectDrawnWell(gm);
    await gm.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
    await expect(gm.getByRole("listitem").filter({ hasText: mikaIs.name })).toHaveCount(0);
    await expect(mika.getByText("This campaign is not here")).toBeVisible();
    await expect(mika.locator("body")).not.toContainText("The Ninth Gate");
  });

test("a link that was taken back does not work", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const mika = await signedIn(await device(), someone());
  const id = await campaign(gm);
  const token = await invite(gm, id);
  await gm.goto(`/campaigns/${id}/invitations`);
  await gm.getByRole("button", { name: /^More for the invitation/ }).click();
  await gm.getByRole("button", { name: "Take back" }).click();
  await expect(gm.getByText("Nobody has a link that works")).toBeVisible();
  await mika.goto(`/campaigns/join#${token}`);
  await expect(mika.getByText("Ask your GM for a new link.")).toBeVisible();
});

test("a co-GM asks players only, and a player leaves with their character", async ({ context, device }) => {
  const [sannaIs, ilseIs, mikaIs] = [someone(), someone(), someone()];
  const gm = await signedIn(context, sannaIs);
  const ilse = await signedIn(await device(), ilseIs);
  const mika = await signedIn(await device(), mikaIs);
  const id = await campaign(gm);
  await join(gm, ilse, id, "co_gm");
  await join(gm, mika, id);
  await characterIn(mika, id, "Rowan");

  await ilse.goto(`/campaigns/${id}/members`);
  await expect(ilse.getByRole("button", { name: `More for ${sannaIs.name}` })).toBeHidden();
  await ilse.getByRole("button", { name: `More for ${mikaIs.name}` }).click();
  await expect(ilse.getByRole("button", { name: "Remove", exact: true })).toBeVisible();
  await expect(ilse.getByRole("button", { name: "Make co-GM" })).toBeHidden();
  await ilse.keyboard.press("Escape");
  await ilse.getByRole("link", { name: "Invite someone" }).click();
  await expect(ilse.getByRole("combobox", { name: "They join as" })).toBeHidden();

  await mika.goto(`/campaigns/${id}`);
  await mika.getByRole("link", { name: /^Members/ }).click();
  await expect(mika.getByRole("heading", { name: "Members" })).toBeVisible();
  await expect(mika.getByRole("link", { name: "Invite someone" })).toBeHidden();
  await expect(mika.getByRole("button", { name: /^More for/ })).toHaveCount(0);
  await expectDrawnWell(mika);
  await mika.getByRole("button", { name: "Leave the campaign" }).click();
  await mika.getByRole("dialog").getByRole("button", { name: "Leave", exact: true }).click();
  await expect(mika).toHaveURL(/\/campaigns$/);
  await expect(mika.locator("body")).not.toContainText("The Ninth Gate");
});
