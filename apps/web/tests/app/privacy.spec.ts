import type { BrowserContext } from "@playwright/test";
import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { character } from "../support/data.ts";
import { sheetOf } from "../support/sheet.ts";

// What others can see, and what a browser that stores nothing can do.

const WELCOME = "Welcome to Sweetroll";

/** Everything that this browser keeps for the app, as text. */
const kept = (context: BrowserContext) => context.storageState({ indexedDB: true }).then(JSON.stringify);

test("the next person on a device finds nothing of the last one", async ({ context }) => {
  const first = someone();
  const page = await signedIn(context, first);
  const id = await character(page);
  const sheet = sheetOf(page);
  await sheet.open(id);
  await sheet.saved();
  expect(await kept(context)).toContain("Rowan");

  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: WELCOME })).toBeVisible();
  await expect.poll(() => kept(context)).not.toContain("Rowan");
  expect(await kept(context)).not.toContain(first.name);

  const next = await signedIn(context, someone());
  await expect(next.getByText("You have no characters yet")).toBeVisible();
  await next.goto(`/characters/${id}`);
  await expect(next.getByText("This character is not here")).toBeVisible();
  await expect(next.getByText("Rowan")).toBeHidden();
});

test("signing out while a character is made leads nowhere", async ({ context }) => {
  const page = await signedIn(context, someone());
  const tab = await context.newPage();
  await tab.goto("/account");
  await page.getByRole("link", { name: "New" }).click();
  await page.getByRole("link", { name: "d20" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Osric");
  let answer = () => {};
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("**/api/v1/characters", async (route) => {
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  });
  await page.getByRole("button", { name: "Create" }).click();
  await tab.getByRole("button", { name: "Sign out" }).click();
  await tab.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: WELCOME })).toBeVisible();
  answer();
  await page.unrouteAll({ behavior: "wait" });
  await page.waitForTimeout(500);
  await expect(page.getByRole("heading", { name: WELCOME })).toBeVisible();
  await expect(page.getByText("Osric")).toBeHidden();
  expect(await kept(context)).not.toContain("Osric");
});

test("a browser that stores nothing shows what the server has", async ({ context }) => {
  await context.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException("Not here.", "InvalidStateError");
    };
  });
  const page = await signedIn(context, someone());
  const id = await character(page);
  const sheet = sheetOf(page);
  await sheet.open(id);
  await expect(sheet.status).toHaveText("Available online only");
  await expect(page.getByText("Changes cannot be saved on this device")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try saving again" })).toBeVisible();
  await expect(sheet.less("Health")).toBeHidden();
  await expectDrawnWell(page);
  await page.goto("/characters");
  await expect(page.getByRole("link", { name: "Rowan" })).toBeVisible();
});

test("a browser without locks shows the character and says why it cannot be changed", async ({ context }) => {
  await context.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "locks", { get: () => undefined }),
  );
  const page = await signedIn(context, someone());
  const sheet = sheetOf(page);
  await sheet.open(await character(page));
  await expect(page.getByText("This browser cannot keep changes safe")).toBeVisible();
  await expect(sheet.less("Health")).toBeHidden();
  await expectDrawnWell(page);
});

test("a device that forgot everything reads it again", async ({ context }) => {
  const page = await signedIn(context, someone());
  const sheet = sheetOf(page);
  await sheet.open(await character(page));
  await sheet.saved();
  await page.goto("/account");
  await page.evaluate(async () => {
    for (const { name } of await indexedDB.databases()) indexedDB.deleteDatabase(name ?? "");
  });
  await expect.poll(() => kept(context)).not.toContain("Rowan");
  await page.goto("/characters");
  await page.getByRole("link", { name: "Rowan" }).click();
  await sheet.saved();
  await expect(sheet.less("Health")).toBeEnabled();
});
