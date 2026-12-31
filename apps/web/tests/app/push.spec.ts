import type { SystemDocumentV1 } from "@sweetroll/rules/schema";
import { expect, signedIn, someone, test } from "../support/app.ts";
import { api, characterOn, publish, trailCharacter } from "../support/data.ts";
import { sheetOf } from "../support/sheet.ts";
import { trailDocument } from "../support/trail.ts";

// When dice may be rolled again, and what happens when the answer to that is lost.

type RollAction = Extract<SystemDocumentV1["actions"][number], { kind: "roll" }>;
type PushPolicy = NonNullable<RollAction["pushPolicy"]>;

test.use({ serviceWorkers: "allow" });

/** Winter Trail with other rules for pushing, and with a spear that can be pushed. */
function pushedBy(change: Partial<PushPolicy>): SystemDocumentV1 {
  const document = structuredClone(trailDocument);
  const test = document.actions.find((action): action is RollAction => action.id === "test_might");
  const policy = { ...(test?.pushPolicy as PushPolicy), ...change };
  if (test) test.pushPolicy = policy;
  for (const template of document.templates)
    for (const action of template.grantedActions)
      if (action.id === "spear_damage" && action.kind === "roll") action.pushPolicy = policy;
  return document;
}

for (const { why, change, says } of [
  {
    why: "every die is locked",
    change: { groups: [{ groupId: "dice", lockedFaces: [1], reportedFaces: [] }] },
    says: "No die is left to roll again.",
  },
  {
    why: "it was a success",
    change: { allowOnSuccess: false, successThreshold: 0 },
    says: "A success cannot be pushed.",
  },
])
  test(`a roll says that it cannot be pushed when ${why}`, async ({ context }) => {
    const page = await signedIn(context, someone());
    const sheet = sheetOf(page);
    await sheet.open(await characterOn(page, await publish(page, pushedBy(change))));
    await sheet.button("Test Might").click();
    await expect(sheet.result("Test Might")).toContainText(says);
    await expect(sheet.result("Test Might").getByRole("button", { name: "Push" })).toBeHidden();
  });

test("a roll with an item cannot be pushed without the item", async ({ context }) => {
  const page = await signedIn(context, someone());
  const sheet = sheetOf(page);
  const { button, dialog } = sheet;
  await sheet.open(await characterOn(page, await publish(page, pushedBy({}))));
  await button("Add to Gear").click();
  await dialog.getByRole("button", { name: "Ash spear" }).click();
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  const gear = page.getByRole("list", { name: "Gear" });
  await gear.getByRole("button", { name: "Damage" }).click();
  const damage = sheet.result("Ash spear: Damage");
  await expect(damage.getByRole("button", { name: "Push" })).toBeEnabled();
  await gear.getByRole("button", { name: /Ash spear/ }).click();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await dialog.getByRole("button", { name: "Remove" }).last().click();
  await expect(damage).toContainText("The action or item of this roll is gone.");
  await expect(damage.getByRole("button", { name: "Push" })).toBeHidden();
});

test("a roll that tells of a resource can be pushed after a new start", async ({ context }) => {
  const page = await signedIn(context, someone());
  const sheet = sheetOf(page);
  const document = pushedBy({});
  const action = document.actions.find(({ id }) => id === "test_might") as RollAction;
  action.outputTemplate = "Health {fields.health.current} of {fields.health.max}: {total}";
  await sheet.open(await characterOn(page, await publish(page, document)));
  await sheet.button("Test Might").click();
  await expect(sheet.result("Test Might")).toBeVisible();
  await page.reload();
  const latest = page.getByRole("region", { name: "Latest rolls" }).getByRole("button");
  await latest.first().click();
  await sheet.dialog.getByRole("button", { name: "Push" }).click();
  await expect(sheet.result("Test Might")).toContainText("It cannot be pushed more often.");
  await expect(latest).toHaveCount(2);
});

test("a push whose answer was lost happens once, also when the app is closed meanwhile", async ({
  context,
}) => {
  const page = await signedIn(context, someone());
  const id = await trailCharacter(page);
  const sheet = sheetOf(page);
  await sheet.open(id);
  // Of a page that the worker takes over while it is open, the test does not see every request.
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.reload();
  await sheet.button("Test Might").click();
  let pushes = 0;
  const lose = page.route("**/push", async (route) => {
    pushes += 1;
    await route.fetch();
    await route.abort();
  });
  await lose;
  await sheet.result("Test Might").getByRole("button", { name: "Push" }).click();
  await expect(sheet.status).toHaveText("Confirming the last change");
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Rowan" })).toBeVisible();
  await expect(sheet.status).not.toHaveText("Saved");
  await page.unroute("**/push");
  await context.setOffline(false);
  await sheet.saved();
  expect(pushes).toBeGreaterThan(0);

  const { events } = await api<{ events: { roll?: { push?: { parentRollId: string | null } } }[] }>(
    page,
    "GET",
    `/characters/${id}/activity`,
  );
  expect(events.filter(({ roll }) => roll?.push?.parentRollId)).toHaveLength(1);
  // What the push gave is there without a network, too.
  await expect(page.getByRole("button", { name: /^Test Might/ })).toHaveCount(3);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole("region", { name: "Latest rolls" }).getByRole("button").first().click();
  await expect(sheet.dialog).toContainText("Trail dice (2d1)");
});
