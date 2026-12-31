import type { Page } from "@playwright/test";
import type { CharacterActivity } from "@sweetroll/contracts";
import { expect, expectDrawnWell, someone, signedIn, test } from "../support/app.ts";
import { builderOf } from "../support/builder.ts";
import { api } from "../support/data.ts";
import { HEIGHTS } from "../support/layout.ts";
import { sheetOf } from "../support/sheet.ts";

// One GM and three players, from an empty system to an adventure that is over.
// Everything is done on the screens. The API is only asked what is saved.

test.use({ serviceWorkers: "allow", viewport: { width: 1280, height: HEIGHTS[1280] } });
test.setTimeout(240_000);

type Player = { page: Page; person: string; characterId: string } & (typeof PLAYERS)[number];

/** Aldric is made at home and brought in, the others are made in the campaign. */
const PLAYERS = [
  { name: "Aldric", width: 360, Might: 2, Agility: 3, Will: 4 },
  { name: "Bryn", width: 768, Might: 3, Agility: 3, Will: 3 },
  { name: "Cora", width: 1280, Might: 4, Agility: 3, Will: 2 },
] as const;
const ATTRIBUTES = ["Might", "Agility", "Will"] as const;

/** What someone rolls with which item, and the attribute that counts. */
const ROLLS = [
  { item: "Longsword", action: "Sword attack", sides: 20, attribute: "Might" },
  { item: "Longsword", action: "Sword damage", sides: 8, attribute: "Might" },
  { item: "Firebolt", action: "Spell attack", sides: 20, attribute: "Will" },
  { item: "Firebolt", action: "Spell damage", sides: 6, attribute: "Will" },
  { item: "Ashguard blade", action: "Sword attack", sides: 20, attribute: "Might" },
  { item: "Ember spell", action: "Spell attack", sides: 20, attribute: "Will" },
] as const;

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string | RegExp) => page.getByRole("link", { name, exact: true });
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const select = (page: Page, name: string) => page.getByRole("combobox", { name, exact: true });

async function makeSystem(gm: Page): Promise<string> {
  const builder = builderOf(gm);
  const { dialog } = builder;
  await gm.goto("/systems");
  await link(gm, "New").click();
  await field(gm, "Name").fill("Tower of Ash");
  await button(gm, "Create").click();
  await builder.go("Attributes");
  await builder.addKind("Hero");
  for (const name of ATTRIBUTES) await builder.addAttribute(name, "Whole number");
  await builder.go("Items");
  for (const [name, kind] of [
    ["Longsword", "Item"],
    ["Firebolt", "Spell"],
    ["Rope", "Item"],
  ] as const) {
    await button(gm, "Item").click();
    await dialog.getByRole("textbox", { name: "Name" }).fill(name);
    await dialog.getByRole("combobox", { name: "Kind" }).selectOption(kind);
    await dialog.getByRole("button", { name: "Add" }).click();
    await expect(field(gm, "Name")).toHaveValue(name);
    for (const roll of ROLLS.filter(({ item }) => item === name)) {
      await button(gm, "Action").click();
      await dialog.getByRole("textbox", { name: "Name" }).fill(roll.action);
      await dialog.getByRole("combobox", { name: "Add an attribute" }).selectOption(roll.attribute);
      await dialog.getByRole("button", { name: "Add" }).click();
      await select(gm, "Die").selectOption(`d${roll.sides}`);
      await expect(gm.getByText("The roll:")).toHaveText(`The roll: d${roll.sides} + ${roll.attribute}`);
      await link(gm, `Back to ${name}`).click();
    }
    await link(gm, "All items").click();
  }
  await builder.saved();

  // It is all there after a new start, and is published for whoever has the link.
  await gm.reload();
  await expect(link(gm, /^Firebolt/)).toBeVisible();
  await button(gm, "Publish").click();
  await dialog.getByRole("button", { name: "Publish" }).click();
  await dialog.getByRole("button", { name: "Close" }).click();
  await gm.goto("/systems");
  await button(gm, "More for Tower of Ash").click();
  await button(gm, "Share").click();
  await dialog.getByRole("combobox", { name: "Who can use it" }).selectOption("Anyone with the link");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await button(gm, "More for Tower of Ash").click();
  await button(gm, "Share").click();
  const toMake = await dialog.getByRole("textbox", { name: "Link to make a character" }).inputValue();
  await dialog.getByRole("button", { name: "Close" }).click();
  return toMake;
}

/** Writes a note as a GM, on the screen for it. */
async function writeNote(gm: Page, campaignId: string, title: string, text: string, whoSees: string) {
  await gm.goto(`/campaigns/${campaignId}/notes/new`);
  await field(gm, "Title").fill(title);
  await field(gm, "Text").fill(text);
  await select(gm, "Who sees it").selectOption(whoSees);
  await button(gm, "Save").click();
  await expect(gm.getByRole("heading", { name: title })).toBeVisible();
}

/** Makes an item of the campaign, on the screen for it. */
async function makeItem(gm: Page, campaignId: string, name: string, how: Record<string, string>) {
  await gm.goto(`/campaigns/${campaignId}/items/new`);
  const { quantity, ...choices } = how;
  for (const [what, choice] of Object.entries(choices)) await select(gm, what).selectOption(choice);
  await field(gm, "Name").fill(name);
  if (quantity) await field(gm, "How many at once").fill(quantity);
  await button(gm, "Save").click();
  await expect(gm.getByRole("heading", { name })).toBeVisible();
}

/** Joins with a link that someone else sent, which is pasted. */
async function joinWithLink(gm: Page, player: Page, campaignId: string) {
  await gm.goto(`/campaigns/${campaignId}/members`);
  await link(gm, "Invite someone").click();
  await button(gm, "Make the link").click();
  const invitation = await field(gm, "The link").inputValue();
  await player.goto("/campaigns");
  await link(player, "Use an invitation").click();
  await field(player, "Invitation link").fill(invitation);
  await button(player, "Open the invitation").click();
  await expect(player.getByRole("heading", { name: "The Missing Caravan" })).toBeVisible();
  await button(player, "Join").click();
  await expect(link(player, /^Village briefing/)).toBeVisible();
  await expect(player.locator("body")).not.toContainText("ambush");
  await expect(link(player, "Prepare")).toBeHidden();
}

async function takeItem(page: Page, item: string, place = "Items") {
  const { dialog, saved } = sheetOf(page);
  await button(page, `Add to ${place}`).click();
  await dialog.getByRole("button", { name: new RegExp(`^${item}`) }).click();
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(entry(page, item)).toBeVisible();
  await saved();
}

/** Something that a character carries or knows, on its sheet. */
const entry = (page: Page, item: string) =>
  page
    .getByRole("list", { name: /^(Items|Spells)$/ })
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: new RegExp(`^${item}`) }) });

/** The last rolls that are saved, and whether each is its dice with the right attribute. */
async function countedRight(page: Page, { characterId, ...values }: Player, count: number) {
  const { events } = await api<CharacterActivity>(page, "GET", `/characters/${characterId}/activity`);
  const rolls = events.flatMap(({ roll }) => (roll ? [roll] : []));
  expect(rolls).toHaveLength(count);
  for (const { output, dice, total } of rolls) {
    const { attribute, sides } = ROLLS.find(({ action }) => output.startsWith(action)) ?? ROLLS[0];
    expect(dice.map((die) => die.sides)).toEqual([sides]);
    expect(total, output).toBe((dice[0]?.value ?? 0) + values[attribute]);
  }
}

type Three = [Player, Player, Player];

async function use(page: Page, { item, action }: { item: string; action: string }) {
  await entry(page, item).getByRole("button", { name: action, exact: true }).click();
  const result = sheetOf(page).result(`${item}: ${action}`);
  await expect(result).toBeVisible();
  await result.getByRole("button", { name: "Close" }).click();
  await expect(result).toBeHidden();
}

test("one GM and three players make and play an adventure", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const people = [someone(), someone(), someone()] as const;
  const pages = await Promise.all(
    PLAYERS.map(async ({ width }, at) =>
      signedIn(
        await device({ viewport: { width, height: 900 }, serviceWorkers: "allow" }),
        people[at] ?? people[0],
      ),
    ),
  );
  const toMake = await makeSystem(gm);

  let id = "";
  await test.step("the GM starts a campaign, and writes for everyone and for GMs only", async () => {
    await gm.goto("/campaigns");
    await link(gm, "New").click();
    await link(gm, /^Tower of Ash/).click();
    await field(gm, "Name").fill("The Missing Caravan");
    await button(gm, "Start the campaign").click();
    await expect(gm.getByText("Nobody is here yet")).toBeVisible();
    id = new URL(gm.url()).pathname.split("/")[2] ?? "";
    const briefing = "Find the caravan near the ruined tower.";
    await writeNote(gm, id, "Village briefing", briefing, "All players");
    await writeNote(gm, id, "The ambush", "The caravan master betrayed the party.", "GM only");
  });

  const players: Player[] = [];
  await test.step("each player joins and has a character", async () => {
    for (const page of pages) await joinWithLink(gm, page, id);
    for (const [at, page] of pages.entries()) {
      const plays = PLAYERS[at] ?? PLAYERS[0];
      const { name } = plays;
      if (at === 0) await page.goto(toMake);
      else await link(page, "New").first().click();
      await field(page, "Name").fill(name);
      await button(page, "Create").click();
      await expect(page.getByRole("heading", { name })).toBeVisible();
      const characterId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
      for (const attribute of ATTRIBUTES) {
        await page.getByRole("button", { name: new RegExp(`^${attribute}.*Change$`) }).click();
        await page
          .getByRole("dialog")
          .getByRole("textbox", { name: attribute })
          .fill(String(plays[attribute]));
        await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
        await expect(page.getByRole("button", { name: `${attribute} ${plays[attribute]}` })).toBeVisible();
      }
      await sheetOf(page).saved();
      if (at === 0) {
        await page.goto(`/campaigns/${id}`);
        await link(page, "Bring in").click();
        await button(page, `Bring in ${name}`).click();
        await page.getByRole("dialog").getByRole("button", { name: "Bring in" }).click();
        await expect(page.getByRole("list", { name: "Your characters" })).toContainText(name);
      }
      players.push({ page, person: people[at]?.name ?? "", characterId, ...plays });
    }
    await gm.goto(`/campaigns/${id}`);
    for (const { name } of PLAYERS)
      await expect(gm.getByRole("list", { name: "Party" }).getByRole("link", { name })).toBeVisible();
  });

  await test.step("the GM makes things for this campaign, one of them in secret", async () => {
    await makeItem(gm, id, "Ashguard blade", { "Works like": "Longsword", "Who sees it": "All players" });
    await makeItem(gm, id, "Ember spell", {
      "What it is": "Spell",
      "Works like": "Firebolt",
      "Who sees it": "All players",
    });
    await makeItem(gm, id, "Caravan supplies", { "Who sees it": "All players", quantity: "3" });
    await makeItem(gm, id, "Secret vault key", { "Who sees it": "GM only" });
  });

  await test.step("everyone takes six things and rolls with four of them", async () => {
    for (const [at, player] of players.entries()) {
      const { page, characterId } = player;
      await sheetOf(page).open(characterId);
      for (const item of ["Longsword", "Ashguard blade", "Caravan supplies"]) await takeItem(page, item);
      for (const spell of ["Firebolt", "Ember spell"]) await takeItem(page, spell, "Spells");
      await button(page, "Add to Items").click();
      const { dialog } = sheetOf(page);
      await expect(dialog).not.toContainText("Secret vault key");
      await dialog.getByRole("button", { name: /^Something of your own/ }).click();
      await field(page, "Name").fill(`Lucky token ${at + 1}`);
      await field(page, "Quantity").fill("2");
      await dialog.getByRole("button", { name: "Add", exact: true }).click();
      await sheetOf(page).saved();
      for (const roll of ROLLS) await use(page, roll);
      await countedRight(page, player, ROLLS.length);
      await page.reload();
      for (const item of ["Longsword", "Ember spell", `Lucky token ${at + 1}`])
        await expect(entry(page, item)).toBeVisible();
      await expectDrawnWell(page);
    }
  });

  await test.step("nobody gets into what belongs to others", async () => {
    const [aldric, bryn] = players as Three;
    await bryn.page.goto(`/characters/${aldric.characterId}`);
    await expect(bryn.page.getByText("This character is not here")).toBeVisible();
    await bryn.page.goto(`/campaigns/${id}/items`);
    await expect(link(bryn.page, /^Ashguard blade/)).toBeVisible();
    await expect(bryn.page.locator("body")).not.toContainText("Secret vault key");
    for (const { characterId, name } of players) {
      await gm.goto(`/characters/${characterId}`);
      await expect(gm.getByRole("heading", { name })).toBeVisible();
      await expect(entry(gm, "Longsword")).toBeVisible();
    }
  });

  await test.step("three people roll at the same moment", async () => {
    await Promise.all(
      players.map(async (player) => {
        await sheetOf(player.page).open(player.characterId);
        for (const at of [0, 2] as const) await use(player.page, ROLLS[at]);
        await countedRight(player.page, player, ROLLS.length + 2);
      }),
    );
  });

  await test.step("a secret is told to one player, then to all, and taken back", async () => {
    const [aldric, bryn, cora] = players as Three;
    const key = "Secret vault key";
    const tell = async (whoSees: string, name?: string) => {
      await gm.goto(`/campaigns/${id}/items`);
      await link(gm, new RegExp(`^${key}`)).click();
      await button(gm, "Edit").click();
      await select(gm, "Who sees it").selectOption(whoSees);
      if (name) await gm.getByRole("checkbox", { name }).click();
      await button(gm, "Save").click();
      await expect(gm.getByText(name ? `Item · ${whoSees}: ${name}` : `Item · ${whoSees}`)).toBeVisible();
    };
    const items = `/campaigns/${id}/items`;
    await Promise.all(players.map(({ page }) => page.goto(items)));
    await tell("Selected players", aldric.person);
    await expect(link(aldric.page, new RegExp(`^${key}`))).toBeVisible();
    await gm.goto(`${items}/seen-by`);
    for (const { person } of players) {
      const who = select(gm, "Player");
      await who.selectOption((await who.getByRole("option", { name: person }).textContent()) ?? "");
      await expect(
        link(gm, /^Ashguard blade/)
          .or(gm.getByText("Ashguard blade"))
          .first(),
      ).toBeVisible();
      await expect(gm.getByText(key)).toHaveCount(person === aldric.person ? 1 : 0);
    }
    for (const { page } of [bryn, cora]) {
      await page.reload();
      await expect(link(page, /^Ashguard blade/)).toBeVisible();
      await expect(page.getByText(key)).toBeHidden();
    }

    // What everyone sees can be taken, and stays where it is when it is a secret again.
    await tell("All players");
    await expect(link(cora.page, new RegExp(`^${key}`))).toBeVisible();
    await sheetOf(bryn.page).open(bryn.characterId);
    await takeItem(bryn.page, key);
    await tell("GM only");
    await expect(link(cora.page, new RegExp(`^${key}`))).toBeHidden();
    await bryn.page.reload();
    await expect(entry(bryn.page, key)).toBeVisible();
    await sheetOf(cora.page).open(cora.characterId);
    await button(cora.page, "Add to Items").click();
    await expect(sheetOf(cora.page).dialog.getByRole("button", { name: /^Ashguard blade/ })).toBeVisible();
    await expect(sheetOf(cora.page).dialog).not.toContainText(key);
    await cora.page.keyboard.press("Escape");
  });

  await test.step("what each carries is counted apart, also without a network", async () => {
    const [aldric, bryn, cora] = players as Three;
    const { dialog, saved, status } = sheetOf(bryn.page);
    await entry(bryn.page, "Caravan supplies")
      .getByRole("button", { name: /^Caravan supplies/ })
      .click();
    await dialog.getByRole("textbox", { name: "Quantity" }).fill("7");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(entry(bryn.page, "Caravan supplies")).toContainText("× 7");
    await saved();
    await cora.page.reload();
    await expect(entry(cora.page, "Caravan supplies")).toContainText("× 3");

    const { page } = aldric;
    const ration = entry(page, "Offline trail ration");
    await sheetOf(page).open(aldric.characterId);
    await expect(entry(page, "Caravan supplies")).toContainText("× 3");
    await page.context().setOffline(true);
    await button(page, "Add to Items").click();
    const adding = sheetOf(page).dialog;
    await adding.getByRole("button", { name: /^Something of your own/ }).click();
    await field(page, "Name").fill("Offline trail ration");
    await adding.getByRole("button", { name: "Add", exact: true }).click();
    await expect(ration).toHaveCount(1);
    await page.reload();
    await expect(ration).toHaveCount(1);
    await expect(sheetOf(page).status).toHaveText("Changes pending");
    await expect(
      entry(page, "Longsword").getByRole("button", { name: "Sword attack", exact: true }),
    ).toBeDisabled();
    await page.context().setOffline(false);
    await sheetOf(page).saved();
    await page.reload();
    await expect(ration).toHaveCount(1);
    await gm.goto(`/characters/${aldric.characterId}`);
    await expect(entry(gm, "Offline trail ration")).toHaveCount(1);
    await expect(status).toHaveText("Saved");
  });

  await test.step("the adventure is over, and everything is archived", async () => {
    await gm.goto(`/campaigns/${id}/settings`);
    await button(gm, "Archive").click();
    await gm.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
    await expect(gm.getByText("This campaign is archived")).toBeVisible();
    await gm.goto("/campaigns");
    await expect(gm.getByText("You are in no campaign yet")).toBeVisible();
    await gm.goto("/systems");
    await button(gm, "More for Tower of Ash").click();
    await button(gm, "Archive").click();
    await expect(gm.getByText("You have no systems yet")).toBeVisible();
    for (const { page, characterId, name } of players) {
      await sheetOf(page).open(characterId);
      await expect(page.getByRole("heading", { name })).toBeVisible();
      await expect(button(page, "Add to Items")).toBeHidden();
    }
  });
});
