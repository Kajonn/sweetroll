import type { Page } from "@playwright/test";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { api } from "../support/data.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { campaign, join, note, revisionOf } from "../support/table.ts";

// What a campaign writes down, and who reads it.

const row = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name }).first();
const write = async (page: Page, title: string, text: string) => {
  await page.getByRole("textbox", { name: "Title" }).fill(title);
  await page.getByRole("textbox", { name: "Text" }).fill(text);
};

for (const width of WIDTHS)
  test(`a GM writes a note for one player, ${width} px`, async ({ context, device }) => {
    const viewport = { width, height: HEIGHTS[width] };
    const gm = await signedIn(context, someone());
    await gm.setViewportSize(viewport);
    const [mika, noor] = await Promise.all([
      device({ viewport }).then((other) => signedIn(other, someone())),
      device().then((other) => signedIn(other, someone())),
    ]);
    const id = await campaign(gm);
    await join(gm, mika, id);
    await join(gm, noor, id);
    await Promise.all([mika, noor].map((page) => page.goto(`/campaigns/${id}/notes`)));
    await expect(mika.getByText("No notes yet")).toBeVisible();
    await expectDrawnWell(mika);

    await gm.goto(`/campaigns/${id}/prepare`);
    await gm.getByRole("link", { name: /^Notes and handouts/ }).click();
    await gm.getByRole("link", { name: "New", exact: true }).click();
    await expect(gm.getByRole("combobox", { name: "Who sees it" })).toHaveValue("gm_only");
    await write(gm, "The miller's letter", "Follow the water.\n\nCount the lanterns.");
    await gm.getByRole("textbox", { name: "Tags" }).fill("handout, the mill");
    await gm.getByRole("combobox", { name: "Who sees it" }).selectOption("Selected players");
    await gm.getByRole("button", { name: "Save" }).click();
    await expect(gm.getByText("Choose at least one player.")).toBeVisible();
    await expectDrawnWell(gm);
    await gm.getByRole("checkbox").first().click();
    await gm.getByRole("button", { name: "Save" }).click();
    await expect(gm.getByRole("heading", { name: "The miller's letter" })).toBeVisible();
    await expect(gm.getByText(/^Selected players: T\w+ · handout · the mill/)).toBeVisible();
    await expectDrawnWell(gm);

    // One of the two reads it, at once.
    const readers = [mika, noor];
    await expect.poll(async () => (await Promise.all(readers.map(seesNote))).sort()).toEqual([false, true]);
    const reader = (await seesNote(mika)) ? mika : noor;
    await reader.getByRole("link", { name: /^The miller's letter/ }).click();
    await expect(reader.getByText("Follow the water.")).toBeVisible();
    await expect(reader.locator("body")).not.toContainText("Selected players:");
    await expect(reader.getByRole("button", { name: "Edit" })).toBeHidden();
    await expectDrawnWell(reader);

    // It is deleted while they read it, and comes back.
    await gm.getByRole("button", { name: "More" }).click();
    await gm.getByRole("button", { name: "Delete" }).click();
    await expect(gm.getByText("“The miller's letter” is deleted")).toBeVisible();
    await expect(reader.getByText("This note is not here")).toBeVisible();
    await expect(reader.locator("body")).not.toContainText("Follow the water.");
    await gm.getByText("Deleted notes").click();
    await expect(gm.getByRole("button", { name: "Recover “The miller's letter”" })).toBeVisible();
    await expectDrawnWell(gm);
    await gm.getByRole("button", { name: "Recover", exact: true }).click();
    await expect(gm.getByText("“The miller's letter” is back")).toBeVisible();
    await reader.goBack();
    await expect(reader.getByRole("link", { name: /^The miller's letter/ })).toBeVisible();
  });

const seesNote = (page: Page) => page.getByRole("link", { name: /^The miller's letter/ }).isVisible();

test("what someone wrote is still there when they come back", async ({ context }) => {
  const gm = await signedIn(context, someone());
  const id = await campaign(gm);
  await gm.goto(`/campaigns/${id}/notes/new`);
  await write(gm, "The bridge", "It is out.");
  await gm.getByRole("textbox", { name: "Tags" }).pressSequentially("old road, north");
  await expect(gm.getByRole("textbox", { name: "Tags" })).toHaveValue("old road, north");
  await gm.getByRole("link", { name: "Characters", exact: true }).click();
  await expect(gm.getByRole("heading", { name: "Characters" })).toBeVisible();
  await gm.goBack();
  await expect(gm.getByRole("textbox", { name: "Text" })).toHaveValue("It is out.");
  await gm.getByRole("button", { name: "Save" }).click();
  await expect(gm.getByRole("button", { name: "Edit" })).toBeVisible();

  await gm.getByRole("button", { name: "Edit" }).click();
  await gm.getByRole("textbox", { name: "Tags" }).press("End");
  await gm.getByRole("textbox", { name: "Tags" }).pressSequentially(", ice");
  await expect(gm.getByRole("textbox", { name: "Tags" })).toHaveValue("old road, north, ice");
  await gm.getByRole("textbox", { name: "Text" }).fill("It holds.");
  await gm.getByRole("link", { name: "Back to Notes" }).click();
  await gm.getByRole("link", { name: /^The bridge/ }).click();
  await expect(gm.getByRole("textbox", { name: "Text" })).toHaveValue("It holds.");
  await gm.getByRole("button", { name: "Cancel" }).click();
  await expect(gm.getByText("It is out.")).toBeVisible();
  await gm.getByRole("button", { name: "Edit" }).click();
  await expect(gm.getByRole("textbox", { name: "Text" })).toHaveValue("It is out.");
});

test("two GMs change the same note", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const ilse = await signedIn(await device(), someone());
  const id = await campaign(gm);
  await join(gm, ilse, id, "co_gm");
  const bridge = await note(gm, id, "The bridge", { body: "It is out." });
  for (const page of [gm, ilse]) {
    await page.goto(`/campaigns/${id}/notes/${bridge}`);
    await page.getByRole("button", { name: "Edit" }).click();
  }
  await gm.getByRole("textbox", { name: "Text" }).fill("It holds.");
  await ilse.getByRole("textbox", { name: "Text" }).fill("Trolls took it.");
  await ilse.getByRole("button", { name: "Save" }).click();
  const told = gm.getByRole("alert");
  await expect(told).toContainText("Someone changed this note while you wrote");
  await expect(told).toContainText("Trolls took it.");
  await expect(gm.getByRole("button", { name: "Save" })).toBeDisabled();
  await expectDrawnWell(gm);
  await told.getByRole("button", { name: "Keep what I wrote" }).click();
  await gm.getByRole("button", { name: "Save" }).click();
  await expect(gm.getByText("It holds.")).toBeVisible();
  await expect(ilse.getByText("It holds.")).toBeVisible();

  // A name of each: the other's title is not lost with the text.
  await gm.getByRole("button", { name: "Edit" }).click();
  await gm.getByRole("textbox", { name: "Text" }).fill("Nobody crosses it.");
  await ilse.getByRole("button", { name: "Edit" }).click();
  await ilse.getByRole("textbox", { name: "Title" }).fill("The old bridge");
  await ilse.getByRole("button", { name: "Save" }).click();
  await gm.getByRole("button", { name: "Go on with theirs" }).click();
  await expect(gm.getByRole("textbox", { name: "Title" })).toHaveValue("The old bridge");
  await expect(gm.getByRole("textbox", { name: "Text" })).toHaveValue("It holds.");
});

test("a player's note is theirs alone, and a GM sees what a player reads", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const mika = await signedIn(await device(), someone());
  const id = await campaign(gm);
  await join(gm, mika, id);
  await note(gm, id, "House rules", { body: "Ones explode.", audience: "all_players" });
  await note(gm, id, "What sleeps below", { body: "A wyrm." });

  await mika.goto(`/campaigns/${id}/notes/new`);
  await expect(mika.getByText("Only you see it.")).toBeVisible();
  await write(mika, "My debts", "Three silver to the miller.");
  await mika.getByRole("button", { name: "Save" }).click();
  await expect(mika.getByRole("button", { name: "Reveal" })).toBeHidden();
  await expectDrawnWell(mika);

  await gm.goto(`/campaigns/${id}/notes`);
  await expect(row(gm, "House rules")).toBeVisible();
  await expect(gm.locator("body")).not.toContainText("My debts");
  await gm.getByRole("link", { name: "See as a player" }).click();
  await expect(row(gm, "House rules")).toBeVisible();
  await expect(gm.getByRole("listitem").filter({ hasText: "What sleeps below" })).toHaveCount(0);
  await expect(gm.locator("body")).not.toContainText("My debts");
  await row(gm, "House rules").getByText("Read it").click();
  await expect(gm.getByText("Ones explode.")).toBeVisible();
  await expectDrawnWell(gm);

  await mika.getByRole("button", { name: "More" }).click();
  await mika.getByRole("button", { name: "Delete" }).click();
  await mika.getByText("Deleted notes").click();
  await mika.getByRole("button", { name: "Recover “My debts”" }).click();
  await expect(mika.getByRole("link", { name: /^My debts/ })).toBeVisible();
  await gm.goto(`/campaigns/${id}/notes`);
  await gm.getByText("Deleted notes").click();
  await expect(gm.getByText("There are none.")).toBeVisible();
});

test("who is taken out of the campaign is no one to see it as", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const [mika, noor] = await Promise.all([1, 2].map(async () => signedIn(await device(), someone())));
  const id = await campaign(gm);
  const [first, second] = [await join(gm, mika!, id), await join(gm, noor!, id)];
  await note(gm, id, "For the first", { audience: "selected_players", grantedUserIds: [first] });
  await gm.goto(`/campaigns/${id}/notes`);
  await gm.getByRole("link", { name: "See as a player" }).click();
  const player = gm.getByRole("combobox", { name: "Player" });
  await player.selectOption(first);
  await expect(row(gm, "For the first")).toBeVisible();
  const takeOut = async (userId: string) =>
    api(gm, "DELETE", `/campaigns/${id}/members/${userId}`, {
      ...(await revisionOf(gm, id)),
      idempotencyKey: crypto.randomUUID(),
    });
  await takeOut(first);
  await expect(player).toHaveValue(second);
  await expect(gm.getByText("For the first")).toBeHidden();
  await takeOut(second);
  await expect(gm.getByText("There are no players in the campaign yet")).toBeVisible();
});
