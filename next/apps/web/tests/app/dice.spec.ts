import type { BrowserContext, Page } from "@playwright/test";
import type { CharacterActivity } from "@sweetroll/contracts";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { api, characterOn, publish } from "../support/data.ts";
import {
  diceRules,
  drawnDice,
  expectDice,
  fallingDice,
  prefer,
  type Roll,
  rollsAsked,
} from "../support/dice.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { sheetOf } from "../support/sheet.ts";

// Dice that fall on the screen of whoever throws them. The other tests have
// them off, as someone who does not want movement.

test.use({ contextOptions: { reducedMotion: "no-preference" } });
test.setTimeout(90_000);

/** The blue in which dice fall when nobody has chosen a color. */
const BLUE = { hue: 219 };

async function thrower(context: BrowserContext) {
  const page = await signedIn(context, someone());
  const id = await characterOn(page, await publish(page, diceRules()));
  const sheet = sheetOf(page);
  await sheet.open(id);
  return { page, id, sheet, asked: rollsAsked(page) };
}

/** The dice of the last rolls as the server keeps them, the last one first. */
async function saved(page: Page, characterId: string) {
  const { events } = await api<CharacterActivity>(page, "GET", `/characters/${characterId}/activity`);
  return events.flatMap(({ roll }) =>
    roll ? [{ total: roll.total, dice: roll.dice.map(({ value }) => value) }] : [],
  );
}

const THROWS: Readonly<Record<string, readonly Roll[]>> = {
  "each die alone": ["Throw a d4", "Throw a d6", "Throw a d8", "Throw a d10", "Throw a d12", "Throw a d20"],
  "many at once": ["Throw them all", "Throw twenty"],
};
for (const [name, rolls] of Object.entries(THROWS))
  test(`${name} falls, and the roll is what the dice show`, async ({ context }) => {
    const { page, id, sheet, asked } = await thrower(context);
    const ofTables: string[] = [];
    page.on("request", (request) => request.url().includes("/campaigns/") && ofTables.push(request.url()));
    for (const [at, roll] of rolls.entries()) {
      const width = WIDTHS[at % WIDTHS.length] ?? 360;
      await page.setViewportSize({ width, height: HEIGHTS[width] });
      await sheet.button(roll).click();
      await expectDice(page, BLUE);
      // The result waits for the dice, and the one before does not pass for it.
      await expect(page.getByRole("region", { name: /^Result of/ })).toBeHidden();
      await expect(sheet.result(roll)).toBeVisible({ timeout: 10_000 });
      const [last] = await saved(page, id);
      await expect(sheet.result(roll)).toContainText(String(last?.total));
      await expect(fallingDice(page)).toBeHidden();
    }
    expect(await saved(page, id)).toHaveLength(rolls.length);
    expect(asked).toEqual(rolls.flatMap(() => ["physical-rolls", "complete"]));
    // At home there is nobody to tell.
    expect(ofTables).toEqual([]);
    await expectDrawnWell(page);
  });

test("only the dice that are rolled again fall for a push", async ({ context }) => {
  const { page, id, sheet, asked } = await thrower(context);
  await sheet.button("Throw a pool").click();
  await expect(sheet.result("Throw a pool")).toBeVisible({ timeout: 10_000 });
  await expect(fallingDice(page)).toBeHidden();
  await sheet.result("Throw a pool").getByRole("button", { name: "Push" }).click();
  await expectDice(page, BLUE);
  await expect.poll(() => saved(page, id), { timeout: 10_000 }).toHaveLength(2);
  await expect(sheet.result("Throw a pool")).toBeVisible();
  const { events } = await api<CharacterActivity>(page, "GET", `/characters/${id}/activity`);
  const [child, root] = events.flatMap(({ roll }) => (roll ? [roll] : []));
  const again = child?.push?.rerolledDiceIds ?? [];
  expect(again.length).toBeGreaterThan(0);
  const kept = (roll = child) => roll?.dice.filter((die) => !again.includes(die.id ?? ""));
  expect(kept()).toEqual(kept(root));
  expect(asked).toEqual(["physical-rolls", "complete", "physical-rolls", "complete"]);
});

test("dice stay in sight when the screen turns", async ({ context }) => {
  const { page, sheet } = await thrower(context);
  await page.setViewportSize({ width: 360, height: 720 });
  await sheet.button("Throw twenty").click();
  await expectDice(page, BLUE);
  await page.setViewportSize({ width: 720, height: 360 });
  await expect
    .poll(async () => {
      const drawn = await drawnDice(page).catch(() => undefined);
      return drawn && drawn.inside && drawn.width > drawn.height;
    })
    .toBe(true);
  await expect(sheet.result("Throw twenty")).toBeVisible({ timeout: 10_000 });
});

test("a roll that no dice can show is rolled at once", async ({ context }) => {
  const { page, sheet, asked } = await thrower(context);
  await sheet.button("Throw a d100").click();
  await expect(sheet.result("Throw a d100")).toBeVisible();
  await expect(fallingDice(page)).toBeHidden();
  expect(asked).toEqual(["physical-rolls", "ordinary"]);
});

for (const [why, prepare] of Object.entries({
  "does not want to see dice": (page: Page) => prefer(page, { show3dDice: false }),
  "does not want movement": (page: Page) => page.emulateMedia({ reducedMotion: "reduce" }),
}))
  test(`someone who ${why} rolls as before`, async ({ context }) => {
    const { page, id, sheet, asked } = await thrower(context);
    await prepare(page);
    await sheet.open(id);
    await sheet.button("Throw a d6").click();
    await expect(sheet.result("Throw a d6")).toBeVisible();
    await expect(fallingDice(page)).toBeHidden();
    expect(asked).toEqual(["ordinary"]);
  });

test("a roll does not fail when the dice cannot be loaded", async ({ context }) => {
  await context.route(/\.wasm$/, (route) => route.abort());
  const { page, id, sheet, asked } = await thrower(context);
  await sheet.button("Throw a d6").click();
  await expect(sheet.result("Throw a d6")).toBeVisible({ timeout: 10_000 });
  expect(asked).toEqual(["physical-rolls", "ordinary"]);
  expect(await saved(page, id)).toHaveLength(1);
});

test("a throw whose answer is lost is told again as it was, and counts once", async ({ context }) => {
  const { page, id, sheet } = await thrower(context);
  const told: (string | null)[] = [];
  await page.route("**/complete", async (route) => {
    told.push(route.request().postData());
    if (told.length > 1) return route.continue();
    await route.fetch();
    await route.abort();
  });
  await sheet.button("Throw them all").click();
  await expect(sheet.result("Throw them all")).toBeVisible({ timeout: 20_000 });
  expect(told).toHaveLength(2);
  expect(told[1]).toBe(told[0]);
  const [only, ...others] = await saved(page, id);
  expect(others).toEqual([]);
  await expect(sheet.result("Throw them all")).toContainText(String(only?.total));
});
