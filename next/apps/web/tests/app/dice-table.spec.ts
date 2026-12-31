import type { BrowserContext, Page } from "@playwright/test";
import type { CharacterActivity } from "@sweetroll/contracts";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { api } from "../support/data.ts";
import { diceRules, expectDice, fallingDice, prefer, type Roll, throwsHeard } from "../support/dice.ts";
import { sheetOf } from "../support/sheet.ts";
import { campaign, characterIn, join } from "../support/table.ts";

// Dice that one person throws and the others at the table see fall.

const reducedMotion = "no-preference";
test.use({ contextOptions: { reducedMotion } });
test.setTimeout(120_000);

const ROSE = { hue: 338, color: "#ce5482" };
const TEAL = { hue: 166, color: "#399c84" };

const told = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });
const latest = (page: Page) => page.getByRole("region", { name: "Latest rolls" });

/** Opens the campaign and waits until the page watches for dice. */
async function atTable(page: Page, campaignId: string) {
  const watching = page.waitForResponse(/\/assets\/watching-/);
  await page.goto(`/campaigns/${campaignId}`);
  await watching;
  await expect(page.getByRole("heading", { level: 1, name: "The Ninth Gate" })).toBeVisible();
}

async function lastRoll(page: Page, characterId: string) {
  const { events } = await api<CharacterActivity>(page, "GET", `/characters/${characterId}/activity`);
  const event = events.find(({ roll }) => roll);
  return event && { rollId: event.rollId, dice: event.roll?.dice };
}

type Device = (
  options?: Parameters<import("@playwright/test").Browser["newContext"]>[0],
) => Promise<BrowserContext>;

/** A GM who looks at the board, and two players: Rowan's, whose dice are rose, and Wren's, whose dice are teal. */
async function table(context: BrowserContext, device: Device) {
  const gm = await signedIn(context, someone());
  const [mika, noor] = await Promise.all([
    signedIn(
      await device({ viewport: { width: 360, height: 720 }, reducedMotion: "no-preference" }),
      someone(),
    ),
    signedIn(
      await device({ viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" }),
      someone(),
    ),
  ]);
  await prefer(mika, { diceColor: ROSE.color });
  await prefer(noor, { diceColor: TEAL.color });
  const id = await campaign(gm, { document: diceRules() });
  await join(gm, mika, id);
  await join(gm, noor, id);
  const rowan = await characterIn(mika, id, "Rowan");
  const wren = await characterIn(noor, id, "Wren");
  await atTable(gm, id);
  return { id, gm, mika, noor, rowan, wren };
}

test("everyone sees the dice of one fall, also when they do not want to see them", async ({
  context,
  device,
}) => {
  const { id, gm, mika, noor, rowan } = await table(context, device);
  await prefer(mika, { show3dDice: false });
  await atTable(noor, id);
  const sheet = sheetOf(mika);
  await sheet.open(rowan);
  const heard = [throwsHeard(gm), throwsHeard(noor)];

  for (const roll of ["Throw a d20", "Throw them all"] satisfies Roll[]) {
    await sheet.button(roll).click();
    await Promise.all([gm, noor].map((page) => expectDice(page, ROSE)));
    // They fall for the others while the one who threw them has the result.
    await expect(sheet.result(roll)).toBeVisible();
    await expect(fallingDice(mika)).toBeHidden();
    // What it came to is told when the dice lie.
    await expect(told(noor, `Rowan: ${roll}`)).toBeVisible({ timeout: 10_000 });
    await expect(fallingDice(noor)).toBeHidden();

    const saved = await lastRoll(mika, rowan);
    for (const page of heard) {
      // The roll has the ID of the throw that it came from.
      const thrown = page.get(saved?.rollId ?? "");
      expect(thrown?.color).toBe(ROSE.color);
      expect(thrown?.settled?.dice.map(({ value }) => value)).toEqual(saved?.dice?.map(({ value }) => value));
    }
    for (const page of [gm, noor]) await expect(latest(page)).toContainText(`Rowan: ${roll}`);
  }
  await expectDrawnWell(noor);
});

test("two throws at once are both seen, each in its color", async ({ context, device }) => {
  const { gm, mika, noor, rowan, wren } = await table(context, device);
  const heard = throwsHeard(gm);
  await sheetOf(mika).open(rowan);
  await sheetOf(noor).open(wren);
  await Promise.all([mika, noor].map((page) => sheetOf(page).button("Throw them all").click()));
  await expectDice(mika, ROSE);
  for (const page of [mika, noor])
    await expect(sheetOf(page).result("Throw them all")).toBeVisible({ timeout: 15_000 });
  await expect(told(gm, "Rowan: Throw them all")).toBeVisible({ timeout: 10_000 });
  await expect(told(gm, "Wren: Throw them all")).toBeVisible();
  await expect.poll(() => [...heard.values()].filter(({ settled }) => settled).length).toBe(2);
  expect([...heard.values()].map(({ color }) => color).sort()).toEqual([TEAL.color, ROSE.color]);
  // Nobody sees their own dice a second time.
  for (const page of [mika, noor]) await expect(fallingDice(page)).toBeHidden({ timeout: 10_000 });
});

test("a throw for the GMs stays among them", async ({ context, device }) => {
  const { id, gm, noor } = await table(context, device);
  await characterIn(gm, id, "Shade");
  await atTable(noor, id);
  const heard = throwsHeard(noor);
  const shade = gm.getByRole("listitem").filter({ hasText: "Shade" }).first();
  await shade.getByText("More rolls", { exact: true }).click();
  await shade.getByRole("button", { name: "Options for Throw a d20" }).click();
  await gm.getByRole("dialog").getByRole("combobox", { name: "Who sees it" }).selectOption("GM only");
  await gm.getByRole("dialog").getByRole("button", { name: "Roll", exact: true }).click();
  await expect(fallingDice(gm)).toBeVisible();
  await expect(sheetOf(gm).result("Shade: Throw a d20")).toBeVisible({ timeout: 10_000 });
  await expect(fallingDice(noor)).toBeHidden();
  expect([...heard.values()]).toEqual([]);
  await expect(latest(noor)).toBeHidden();
});

test("someone whose connection comes back sees what was rolled, and the next dice fall", async ({
  context,
  device,
}) => {
  const { id, mika, noor, rowan } = await table(context, device);
  await atTable(noor, id);
  const sheet = sheetOf(mika);
  await sheet.open(rowan);
  await noor.context().setOffline(true);
  await sheet.button("Throw twenty").click();
  await expect(sheet.result("Throw twenty")).toBeVisible({ timeout: 15_000 });
  await noor.context().setOffline(false);
  await expect(latest(noor)).toContainText("Rowan: Throw twenty", { timeout: 20_000 });
  await expect(told(noor, "Rowan: Throw twenty")).toBeVisible({ timeout: 10_000 });
  await expect(fallingDice(noor)).toBeHidden({ timeout: 10_000 });
  await sheet.button("Throw a d6").click();
  await expectDice(noor, ROSE);
  await expect(told(noor, "Rowan: Throw a d6")).toBeVisible({ timeout: 10_000 });
});
