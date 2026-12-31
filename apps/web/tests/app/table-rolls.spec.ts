import { advancedD20Document, bridgeContestDocument, emberRoadDocument } from "@sweetroll/rules/fixtures";
import type { Page } from "@playwright/test";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { api, characterOn } from "../support/data.ts";
import { EACH_DICE } from "../support/each-dice.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { sheetOf } from "../support/sheet.ts";
import { campaign, characterIn, join, openToAll, revisionOf } from "../support/table.ts";
import { trailDocument } from "../support/trail.ts";

// Rolls between people: what a GM rolls on the board, what one does to
// another, and who may see and push a roll.

const row = (page: Page, name: string) => page.getByRole("listitem").filter({ hasText: name }).first();
const latest = (page: Page) => page.getByRole("region", { name: "Latest rolls" });

for (const { name, document, action, shows } of EACH_DICE)
  test(`${name}: a GM rolls them on the board`, async ({ context }) => {
    const gm = await signedIn(context, someone());
    const id = await campaign(gm, { document });
    await characterIn(gm, id, "Guide", { entityDefinitionId: document.entities[0]!.id });
    await gm.goto(`/campaigns/${id}`);
    for (const width of WIDTHS) {
      await gm.setViewportSize({ width, height: HEIGHTS[width] });
      await row(gm, "Guide").getByRole("button", { name: action, exact: true }).click();
      await expect(gm.getByRole("region", { name: `Result of Guide: ${action}` })).toContainText(shows);
      await expectDrawnWell(gm);
    }
    await expect(latest(gm).getByRole("button", { name: new RegExp(`^Guide: ${action}`) })).toHaveCount(3);
  });

test("the board shows what the rules work out", async ({ context }) => {
  const gm = await signedIn(context, someone());
  const id = await campaign(gm, { document: advancedD20Document() });
  const captain = await characterIn(gm, id, "Watch captain", { entityDefinitionId: "character" });
  await gm.goto(`/campaigns/${id}`);
  const health = row(gm, "Watch captain").getByRole("button", { name: /^Health / });
  await expect(health).toContainText("10/10");
  const { revision } = await api<{ revision: number }>(gm, "GET", `/characters/${captain}`);
  await api(gm, "POST", `/characters/${captain}/fields/level/set`, {
    value: 5,
    expectedRevision: revision,
    idempotencyKey: crypto.randomUUID(),
  });
  await expect(health).toContainText("10/18");
});

test("a roll against someone is answered", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const [mika, noor] = await Promise.all([
    signedIn(await device({ viewport: { width: 360, height: HEIGHTS[360] } }), someone()),
    signedIn(await device({ viewport: { width: 768, height: HEIGHTS[768] } }), someone()),
  ]);
  // Someone can challenge a gate, too, and no gate is here yet.
  const document = structuredClone(bridgeContestDocument);
  const defense = { kind: "integer", id: "defense", label: "Defense", default: 12, required: true } as const;
  document.entities.push({
    id: "gate",
    label: "Gate",
    kind: "npc",
    fields: [{ ...defense, min: 0, max: 30, step: 1 }],
  });
  const attack = document.actions.find((action) => action.id === "attack");
  document.actions.push({
    ...(attack as Extract<typeof attack, { kind: "roll" }>),
    id: "ram",
    label: "Ram a gate",
    target: { entityId: "gate" },
    expressionId: "ram_expr",
  });
  const counts = document.expressions.find(({ id }) => id === "attack_expr")!;
  document.expressions.push({ ...counts, id: "ram_expr" });
  document.sheets[0]!.sections.at(-1)!.elements.push({ kind: "action", id: "ram_element", actionId: "ram" });
  const id = await campaign(gm, { document });
  await join(gm, mika, id);
  await join(gm, noor, id);
  const kind = { entityDefinitionId: "character" };
  const striker = sheetOf(mika);
  await striker.open(await characterIn(mika, id, "Striker", kind));

  await striker.button("Ram a gate").click();
  await expect(striker.dialog).toContainText("Nobody in the campaign can be the target.");
  await striker.dialog.getByRole("button", { name: "Roll", exact: true }).click();
  await expect(striker.dialog).toContainText("Choose whom it is against.");
  await expectDrawnWell(mika);
  await mika.keyboard.press("Escape");

  const defender = sheetOf(noor);
  await defender.open(await characterIn(noor, id, "Defender", kind));
  await defender.button("Counter the challenge").click();
  await expect(defender.dialog).toContainText("There is no roll to answer yet.");
  await noor.keyboard.press("Escape");

  await striker.button("Bridge attack").click();
  await striker.dialog.getByRole("combobox", { name: "Against" }).selectOption("Defender");
  await expectDrawnWell(mika);
  await striker.dialog.getByRole("button", { name: "Roll", exact: true }).click();
  await expect(striker.result("Bridge attack")).toContainText("Attack margin:");
  const heard = noor.getByRole("status").filter({ hasText: "Striker: Bridge attack" });
  await expect(heard).toBeVisible();

  // Each player answers a roll once.
  const answers = defender.dialog.getByRole("combobox", { name: "In answer to" });
  await defender.button("Counter the challenge").click();
  const offered = answers.getByRole("option", { name: /^Attack margin: / });
  await expect(offered).toHaveCount(1);
  await answers.selectOption({ index: 1 });
  await expectDrawnWell(noor);
  await defender.dialog.getByRole("button", { name: "Roll", exact: true }).click();
  await expect(defender.result("Counter the challenge")).toContainText("Contest margin:");
  await defender.button("Counter the challenge").click();
  await expect(answers).toBeVisible();
  await expect(offered).toHaveCount(0);
  await noor.keyboard.press("Escape");

  // A GM does the same for anyone on the board.
  await gm.goto(`/campaigns/${id}`);
  await row(gm, "Striker").getByText("Rolls", { exact: true }).click();
  await row(gm, "Striker").getByRole("button", { name: "Bridge attack", exact: true }).click();
  const dialog = gm.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Against" }).selectOption("Defender");
  await expectDrawnWell(gm);
  await dialog.getByRole("button", { name: "Roll", exact: true }).click();
  await expect(gm.getByRole("region", { name: "Result of Striker: Bridge attack" })).toBeVisible();
});

test("two players draw from one deck, and a GM shuffles it", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const people = await Promise.all([1, 2].map(async () => signedIn(await device(), someone())));
  const id = await campaign(gm, { document: emberRoadDocument });
  const sheets = [];
  for (const [index, person] of people.entries()) {
    await join(gm, person, id);
    const sheet = sheetOf(person);
    await sheet.open(
      await characterIn(person, id, ["Seer", "Scout"][index]!, { entityDefinitionId: "character" }),
    );
    sheets.push(sheet);
  }
  const draws = sheets.map(({ button }) => button(/^Read the omens \d/));
  for (const draw of draws) await expect(draw).toContainText("12 of 12 cards left");

  // Both in the same moment, and each knows at once what the other left.
  await Promise.all(draws.map((draw) => draw.click()));
  for (const draw of draws) await expect(draw).toContainText("8 of 12 cards left");
  const drawn = await Promise.all(
    sheets.map(async (sheet) => {
      const cards = sheet.result("Read the omens").getByRole("list").first().getByRole("listitem");
      await expect(cards).toHaveCount(2);
      return cards.allInnerTexts();
    }),
  );
  expect(new Set(drawn.flat()).size).toBe(4);
  for (const { page } of sheets) await expectDrawnWell(page);

  await gm.goto(`/campaigns/${id}`);
  await row(gm, "Seer").getByText("Rolls", { exact: true }).click();
  await row(gm, "Seer").getByRole("button", { name: "Gather the omens", exact: true }).click();
  for (const draw of draws) await expect(draw).toContainText("12 of 12 cards left");
});

test("a roll for the GMs is gone for someone who is none any more", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const ilse = await signedIn(await device(), someone());
  const id = await campaign(gm);
  const userId = await join(gm, ilse, id, "co_gm");
  const shade = await characterIn(gm, id, "Shade", { controllerUserIds: [userId] });
  await gm.goto(`/campaigns/${id}`);
  await row(gm, "Shade").getByText("Rolls", { exact: true }).click();
  await row(gm, "Shade").getByRole("button", { name: "Options for Test Might" }).click();
  await gm.getByRole("dialog").getByRole("combobox", { name: "Who sees it" }).selectOption("GM only");
  await gm.getByRole("dialog").getByRole("button", { name: "Roll", exact: true }).click();
  await expect(gm.getByRole("region", { name: "Result of Shade: Test Might" })).toBeVisible();

  // Another GM sees it on the sheet and pushes it, which stays among them too.
  const sheet = sheetOf(ilse);
  await sheet.open(shade);
  await latest(ilse).getByRole("button").first().click();
  await expect(sheet.dialog).toContainText("GM only");
  await sheet.dialog.getByRole("button", { name: "Push" }).click();
  await expect(sheet.result("Test Might")).toContainText("GM only");
  await expect(latest(ilse).getByRole("button")).toHaveCount(2);

  await api(gm, "PATCH", `/campaigns/${id}/members/${userId}`, {
    role: "player",
    ...(await revisionOf(gm, id)),
    idempotencyKey: crypto.randomUUID(),
  });
  await expect(latest(ilse)).toBeHidden();
  await expect(sheet.less("Health")).toBeEnabled();
  await ilse.reload();
  await expect(sheet.less("Health")).toBeEnabled();
  await expect(latest(ilse)).toBeHidden();
  await expect(sheet.result("Test Might")).toBeHidden();
});

test("two GMs push the same roll in the same moment, and it happens once", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const ilse = await signedIn(await device(), someone());
  const id = await campaign(gm);
  await join(gm, ilse, id, "co_gm");
  const hound = await characterIn(gm, id, "Marsh hound");
  const sheets = [sheetOf(gm), sheetOf(ilse)];
  for (const sheet of sheets) await sheet.open(hound);
  await sheets[0]!.button("Test Might").click();
  for (const { page } of sheets) {
    await expect(latest(page).getByRole("button")).toHaveCount(1);
    await latest(page).getByRole("button").click();
    await expect(page.getByRole("dialog").getByRole("button", { name: "Push" })).toBeEnabled();
  }
  await Promise.all(sheets.map(({ dialog }) => dialog.getByRole("button", { name: "Push" }).click()));
  for (const { page } of sheets) await expect(latest(page).getByRole("button")).toHaveCount(2);
  const { events } = await api<{ events: { roll?: object }[] }>(gm, "GET", `/campaigns/${id}/activity`);
  expect(events.filter(({ roll }) => roll)).toHaveLength(2);
});

test("a roll cannot be pushed any more once its character came to another table", async ({
  context,
  device,
}) => {
  const gm = await signedIn(context, someone());
  const mika = await signedIn(await device(), someone());
  // Everyone finds a public system, also the other tests, so it has a name of its own.
  const metadata = { ...trailDocument.metadata, name: "Roads to Another Table" };
  const id = await campaign(gm, { document: { ...trailDocument, metadata } });
  await join(gm, mika, id);
  const rowan = await characterOn(mika, await openToAll(gm, id));
  const sheet = sheetOf(mika);
  await sheet.open(rowan);
  await sheet.button("Test Might").click();
  await expect(sheet.result("Test Might").getByRole("button", { name: "Push" })).toBeEnabled();

  await mika.goto(`/campaigns/${id}/characters/bring-in`);
  await mika.getByRole("button", { name: "Bring in Rowan" }).click();
  await mika.getByRole("dialog").getByRole("button", { name: "Bring in" }).click();
  await expect(row(mika, "Rowan")).toBeVisible();
  await sheet.open(rowan);
  await expect(sheet.less("Health")).toBeEnabled();
  await expect(mika.getByRole("button", { name: "Push" })).toBeHidden();
  await expect(latest(mika)).toBeHidden();
});
