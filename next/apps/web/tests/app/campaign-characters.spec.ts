import type { Page } from "@playwright/test";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { api, characterOn } from "../support/data.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { sheetOf } from "../support/sheet.ts";
import { campaign, characterIn, join, openToAll } from "../support/table.ts";
import { trailDocument } from "../support/trail.ts";

// Who plays what in a campaign, and how a character comes into it.

const row = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name }).first();
const whoPlays = (page: Page, name: string) => page.getByRole("dialog", { name: `Who plays ${name}?` });

for (const width of WIDTHS)
  test(`a GM makes a character for a player, who takes it over, ${width} px`, async ({ context, device }) => {
    const viewport = { width, height: HEIGHTS[width] };
    const gm = await signedIn(context, someone());
    await gm.setViewportSize(viewport);
    const player = someone();
    const mika = await signedIn(await device({ viewport }), player);
    const id = await campaign(gm);
    await join(gm, mika, id);
    await mika.goto(`/campaigns/${id}`);
    await expect(mika.getByText("You have no character here yet")).toBeVisible();

    await gm.goto(`/campaigns/${id}/prepare`);
    await gm.getByRole("link", { name: /^Characters 0/ }).click();
    await expect(gm.getByText("There are no characters yet")).toBeVisible();
    await expectDrawnWell(gm);
    await gm.getByRole("link", { name: "New", exact: true }).click();
    await gm.getByRole("button", { name: "Create" }).click();
    await expect(gm.getByText("Give it a name.")).toBeVisible();
    await gm.getByRole("textbox", { name: "Name" }).fill("Old Hedda");
    await expectDrawnWell(gm);
    await gm.getByRole("button", { name: "Create" }).click();
    await expect(gm.getByRole("heading", { name: "Old Hedda" })).toBeVisible();
    await gm.goBack();
    await expect(row(gm, "Old Hedda")).toContainText("Nobody plays it");
    await expectDrawnWell(gm);

    // The player hears of it at once, and it is theirs when they say so.
    await gm.getByRole("button", { name: "Players of Old Hedda" }).click();
    const offer = whoPlays(gm, "Old Hedda").getByRole("group", { name: "Or offer it to" });
    await expectDrawnWell(gm);
    await offer.getByRole("checkbox").click();
    await whoPlays(gm, "Old Hedda").getByRole("button", { name: "Save" }).click();
    await expect(whoPlays(gm, "Old Hedda")).toBeHidden();
    await expect(row(gm, "Old Hedda")).toContainText(/Nobody plays it · offered to T/);
    await expect(mika.getByText("A GM made a character for you: Old Hedda")).toBeVisible();
    await expectDrawnWell(mika);
    await mika.getByRole("button", { name: "Take over" }).click();
    await expect(row(mika, "Old Hedda")).toContainText("Health 12/12");
    await expect(mika.getByRole("button", { name: "Take over" })).toBeHidden();
    await expect(gm.getByRole("region", { name: "Party" })).toContainText("Old Hedda");
    await expect(row(gm, "Old Hedda")).not.toContainText("offered");
  });

test("a GM says who plays a character while someone plays it", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const [mika, ilse] = await Promise.all([
    device().then((other) => signedIn(other, someone())),
    device().then((other) => signedIn(other, someone())),
  ]);
  const id = await campaign(gm);
  const player = await join(gm, mika, id);
  await join(gm, ilse, id, "co_gm");
  const hedda = await characterIn(gm, id, "Old Hedda", { controllerUserIds: [player] });
  await gm.goto(`/campaigns/${id}/characters`);
  await gm.getByRole("button", { name: "Players of Old Hedda" }).click();
  const dialog = whoPlays(gm, "Old Hedda");
  const plays = dialog.getByRole("group", { name: "Plays it now" }).getByRole("checkbox");
  await expect(plays).toHaveCount(3);
  await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();

  // What the player does on the sheet meanwhile is no reason to ask again.
  const sheet = sheetOf(mika);
  await sheet.open(hedda);
  await sheet.less("Health").click();
  await sheet.saved();
  await plays.first().click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(row(gm, "Old Hedda")).toContainText(/You, T|T\w+, You/);

  // Another GM changes the same thing first: that one stays, and is shown.
  await gm.getByRole("button", { name: "Players of Old Hedda" }).click();
  await ilse.goto(`/campaigns/${id}/characters`);
  await ilse.getByRole("button", { name: "Players of Old Hedda" }).click();
  await gm.route(
    "**/assign",
    async (route) => {
      const other = whoPlays(ilse, "Old Hedda");
      const chosen = other.getByRole("group").first().getByRole("checkbox", { checked: true });
      await chosen.nth(1).click();
      await chosen.click();
      await other.getByRole("button", { name: "Save" }).click();
      await expect(other).toBeHidden();
      await route.continue();
    },
    { times: 1 },
  );
  await plays.nth(1).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText(/^This was changed somewhere else/)).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(row(gm, "Old Hedda")).toContainText("Nobody plays it");

  // Whoever does not play it any more does not see it any more.
  await expect(mika.getByRole("heading", { name: "Old Hedda" })).toBeHidden();
});

test("a player makes a character by rules that they have nowhere else", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const mika = await signedIn(await device(), someone());
  const id = await campaign(gm);
  await join(gm, mika, id);
  await mika.goto(`/campaigns/${id}/characters`);
  await expect(mika.getByText("You have no character here yet")).toBeVisible();
  await mika.getByRole("link", { name: "New", exact: true }).first().click();
  await expect(mika.getByRole("combobox", { name: "Who plays it" })).toBeHidden();
  await mika.getByRole("textbox", { name: "Name" }).fill("Rowan");
  await mika.getByRole("button", { name: "Create" }).click();
  await expect(mika.getByRole("heading", { name: "Rowan" })).toBeVisible();
  await gm.goto(`/campaigns/${id}`);
  await expect(gm.getByRole("region", { name: "Party" })).toContainText("Rowan");
});

test("a player brings in a character of their own, and it stays theirs", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const mika = await signedIn(await device(), someone());
  // Everyone finds a public system, also the other tests, so it has a name of its own.
  const metadata = { ...trailDocument.metadata, name: "Roads for Everyone" };
  const id = await campaign(gm, { document: { ...trailDocument, metadata } });
  await join(gm, mika, id);
  const versionId = await openToAll(gm, id);
  await mika.goto(`/campaigns/${id}/characters/bring-in`);
  await expect(mika.getByText("You have no character that fits here")).toBeVisible();

  await characterOn(mika, versionId);
  await mika.goto(`/campaigns/${id}`);
  await mika.getByRole("link", { name: "Bring in" }).click();
  await mika.getByRole("button", { name: "Bring in Rowan" }).click();
  const asks = mika.getByRole("dialog", { name: "Bring Rowan into The Ninth Gate?" });
  await expect(asks).toContainText("The GMs can read the whole sheet and change it.");
  await expectDrawnWell(mika);
  // Something else changes in the campaign meanwhile, which is no reason to ask again.
  await characterIn(gm, id, "Marsh hound");
  await asks.getByRole("button", { name: "Bring in" }).click();
  await expect(row(mika, "Rowan")).toContainText("Health 12/12");

  await gm.goto(`/campaigns/${id}/characters`);
  await gm.getByRole("button", { name: "Players of Rowan" }).click();
  await expect(whoPlays(gm, "Rowan").getByRole("checkbox", { checked: true })).toBeDisabled();
  await expect(whoPlays(gm, "Rowan")).toContainText("Brought it in, so they keep it");
  const { characters } = await api<{ characters: { campaign: { title: string } | null }[] }>(
    mika,
    "GET",
    "/characters/library",
  );
  expect(characters).toMatchObject([{ campaign: { title: "The Ninth Gate" } }]);
});

test("someone is found among many characters", async ({ context }) => {
  const gm = await signedIn(context, someone());
  const document = structuredClone(trailDocument);
  document.entities.push({ id: "hound", label: "Marsh hound", kind: "npc", fields: [] });
  const id = await campaign(gm, { document });
  for (let at = 1; at <= 11; at += 1)
    await characterIn(gm, id, `Hound ${at}`, { entityDefinitionId: "hound" });
  await characterIn(gm, id, "Fen the smith");
  const find = gm.getByRole("searchbox", { name: "Find a character" });
  for (const place of ["", "/characters"]) {
    await gm.goto(`/campaigns/${id}${place}`);
    await expect(gm.getByRole("list", { name: "Marsh hound" }).getByRole("listitem")).toHaveCount(11);
    await expect(row(gm, "Fen the smith")).toBeVisible();
    // With twelve of them everyone is seen soon enough.
    await expect(find).toBeHidden();
  }
  await characterIn(gm, id, "Old Fennel");
  await expect(find).toBeVisible();
  for (const place of ["/characters", ""]) {
    await gm.goto(`/campaigns/${id}${place}`);
    await find.fill("fen");
    await expect(row(gm, "Old Fennel")).toBeVisible();
    await expect(row(gm, "Fen the smith")).toBeVisible();
    await expect(row(gm, "Hound")).toBeHidden();
    await expectDrawnWell(gm);
    await find.fill("dragon");
    await expect(gm.getByText("No character has this name")).toBeVisible();
    await find.fill("");
    await expect(row(gm, "Hound 11")).toBeVisible();
  }
});
