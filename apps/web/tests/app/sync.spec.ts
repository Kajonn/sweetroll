import type { BrowserContext, Page, Route } from "@playwright/test";
import { expect, signedIn, someone, test } from "../support/app.ts";
import { api, character } from "../support/data.ts";
import { sheetOf } from "../support/sheet.ts";

// The promises of spec/offline.md in a real browser, with its own storage,
// locks and streams, against the real server.

const ADJUST = "**/api/v1/characters/*/resources/*/adjust";
const PLAY = "**/api/v1/characters/*/play";
const HEALTH = "Health";

/** Someone with a character whose sheet is open and can be edited. */
async function atTheTable(context: BrowserContext, person = someone()) {
  const page = await signedIn(context, person);
  const id = await character(page);
  const sheet = sheetOf(page);
  await sheet.open(id);
  await expect(sheet.less(HEALTH)).toBeVisible();
  const start = (await onServer(page, id)) ?? 0;
  return { page, id, sheet, start };
}

const revisionOf = async (page: Page, id: string) =>
  (await api<{ revision: number }>(page, "GET", `/characters/${id}`)).revision;

/** What another device does meanwhile. */
async function elsewhere(page: Page, id: string, delta: number) {
  await api(page, "POST", `/characters/${id}/resources/health/adjust`, {
    delta,
    expectedRevision: await revisionOf(page, id),
    idempotencyKey: crypto.randomUUID(),
  });
}
const onServer = async (page: Page, id: string) => {
  const { values } = await api<{ values: Record<string, { current: number }> }>(
    page,
    "GET",
    `/characters/${id}`,
  );
  return values.health?.current;
};

test("a sheet opens with one read, saves, rolls and follows other devices", async ({ context }) => {
  const { page, id, sheet, start } = await atTheTable(context);
  let reads = 0;
  await page.route(PLAY, (route) => {
    reads += 1;
    return route.continue();
  });
  await page.reload();
  await sheet.shows(HEALTH, start);
  await sheet.saved();
  expect(reads).toBe(1);

  await sheet.less(HEALTH).click();
  await sheet.shows(HEALTH, start - 1);
  await expect.poll(() => onServer(page, id)).toBe(start - 1);

  await elsewhere(page, id, -2);
  await sheet.shows(HEALTH, start - 3);

  await sheet.button("Check").click();
  await expect(sheet.result("Check")).toContainText(/\d/);
});

test("changes made without a network are sent when it is back", async ({ context }) => {
  const { page, id, sheet, start } = await atTheTable(context);
  await context.setOffline(true);
  await sheet.less(HEALTH).click();
  await sheet.less(HEALTH).click();
  await sheet.shows(HEALTH, start - 2);
  await expect(sheet.status).toHaveText("Changes pending");
  await expect(page.getByText("You are offline")).toBeVisible();
  await expect(page.getByText("Not confirmed yet")).toBeVisible();
  // Dice are thrown by the server.
  await expect(sheet.button("Check")).toBeDisabled();
  await context.setOffline(false);
  await sheet.saved();
  await expect(sheet.button("Check")).toBeEnabled();
  await expect(page.getByText("Not confirmed yet")).toBeHidden();
  expect(await onServer(page, id)).toBe(start - 2);
});

test("a change whose answer was lost happens once", async ({ context }) => {
  const { page, id, sheet, start } = await atTheTable(context);
  const lose = async (route: Route) => {
    await route.fetch();
    await route.abort();
  };
  await page.route(ADJUST, lose);
  await sheet.less(HEALTH).click();
  await expect(sheet.status).toHaveText("Confirming the last change");
  expect(await onServer(page, id)).toBe(start - 1);
  // The page is closed before it hears of it.
  await page.unroute(ADJUST, lose);
  await page.reload();
  await sheet.saved();
  await sheet.shows(HEALTH, start - 1);
  expect(await onServer(page, id)).toBe(start - 1);
});

test("a conflict is shown and nothing is overwritten", async ({ context, device }) => {
  const person = someone();
  const { page, id, sheet, start } = await atTheTable(context, person);
  const phone = await signedIn(await device(), person);

  await context.setOffline(true);
  await sheet.less(HEALTH).click();
  await elsewhere(phone, id, -3);
  await context.setOffline(false);
  await expect(sheet.dialog).toContainText("Health was changed somewhere else");
  await expect(sheet.dialog).toContainText(
    `You took 1 from Health. It was ${start} then. It is ${start - 3} now.`,
  );
  expect(await onServer(phone, id)).toBe(start - 3);

  // Whoever does not know yet can look at the sheet first.
  await page.keyboard.press("Escape");
  await expect(sheet.status).toContainText("Needs review before continuing");
  await sheet.shows(HEALTH, start - 3);
  await page.getByRole("button", { name: "Review" }).click();
  await sheet.dialog.getByRole("button", { name: `Take 1 from ${start - 3}` }).click();
  await sheet.saved();
  await expect(sheet.dialog).toBeHidden();
  expect(await onServer(phone, id)).toBe(start - 4);

  await context.setOffline(true);
  await sheet.less(HEALTH).click();
  await elsewhere(phone, id, 2);
  await context.setOffline(false);
  await sheet.dialog.getByRole("button", { name: `Keep ${start - 2}` }).click();
  await sheet.saved();
  await sheet.shows(HEALTH, start - 2);
  expect(await onServer(phone, id)).toBe(start - 2);
});

test("nobody is asked when someone else changed something else", async ({ context, device }) => {
  const person = someone();
  const { page, id, sheet, start } = await atTheTable(context, person);
  const phone = await signedIn(await device(), person);
  await context.setOffline(true);
  await sheet.less(HEALTH).click();
  await sheet.less(HEALTH).click();
  await api(phone, "PATCH", `/characters/${id}`, {
    command: "rename",
    name: "Rowan the Wet",
    expectedRevision: await revisionOf(phone, id),
    idempotencyKey: crypto.randomUUID(),
  });
  await context.setOffline(false);
  await expect(page.getByRole("heading", { name: "Rowan the Wet" })).toBeVisible();
  await sheet.saved();
  await expect(sheet.dialog).toBeHidden();
  await sheet.shows(HEALTH, start - 2);
  expect(await onServer(phone, id)).toBe(start - 2);
});

test("one tab edits, and the next takes over", async ({ context }) => {
  const { page, id, sheet, start } = await atTheTable(context);
  const second = sheetOf(await context.newPage());
  await second.open(id);
  const elsewhereNotice = second.page.getByText("This character is open in another tab");
  await expect(elsewhereNotice).toBeVisible();
  await expect(second.less(HEALTH)).toBeHidden();
  await expect(second.button("Check")).toBeDisabled();

  await page.bringToFront();
  await sheet.less(HEALTH).click();
  await expect(second.page.getByText(new RegExp(`^${start - 1}/`))).toBeVisible();
  await page.close();
  await expect(elsewhereNotice).toBeHidden();
  await second.less(HEALTH).click();
  await second.saved();
  await expect.poll(() => onServer(second.page, id)).toBe(start - 2);
});

test("a character that was given away disappears, also from the device", async ({ context, device }) => {
  const { page, id, sheet } = await atTheTable(context);
  const other = await signedIn(await device(), someone());
  const { user } = await api<{ user: { id: string } }>(other, "GET", "/session");
  await api(page, "POST", `/characters/${id}/ownership-transfer`, {
    toUserId: user.id,
    expectedRevision: await revisionOf(page, id),
    idempotencyKey: crypto.randomUUID(),
  });
  await expect(page.getByText("This character is not here")).toBeVisible();
  await expect(sheet.button("Check")).toBeHidden();
  const kept = await page.evaluate(async (id) => {
    const [database] = await indexedDB.databases();
    const opening = indexedDB.open(database?.name ?? "");
    await new Promise((resolve) => (opening.onsuccess = resolve));
    const reading = opening.result.transaction("characters").objectStore("characters").get(id);
    await new Promise((resolve) => (reading.onsuccess = resolve));
    return reading.result === undefined ? "nothing" : JSON.stringify(reading.result);
  }, id);
  expect(kept).toBe("nothing");
});

test("a device that is full refuses changes instead of losing them", async ({ context }) => {
  const { page, id, sheet, start } = await atTheTable(context);
  // Chromium remembers for a while how much is free, so a smaller quota comes too late.
  const fill = (full: boolean) =>
    page.evaluate((full) => {
      const store = IDBObjectStore.prototype as IDBObjectStore & { real?: IDBObjectStore["put"] };
      store.real ??= store.put;
      store.put = full
        ? () => {
            throw new DOMException("The device is full.", "QuotaExceededError");
          }
        : store.real;
    }, full);
  await fill(true);
  await sheet.less(HEALTH).click();
  await expect(sheet.status).toContainText("Local storage unavailable; changes are not saved");
  const shown = (value: number) => expect(page.getByText(new RegExp(`^${value}/`))).toBeVisible();
  await shown(start);
  expect(await onServer(page, id)).toBe(start);
  // Reading goes on.
  await elsewhere(page, id, -2);
  await shown(start - 2);

  await fill(false);
  await page.getByRole("button", { name: "Try saving again" }).click();
  await sheet.less(HEALTH).click();
  await sheet.saved();
  await expect.poll(() => onServer(page, id)).toBe(start - 3);
});

test("what was tapped just before leaving the sheet is sent", async ({ context }) => {
  const { page, id, sheet, start } = await atTheTable(context);
  await page.evaluate((name) => {
    const less = document.querySelector<HTMLButtonElement>(`button[aria-label="${name}: 1 less"]`)!;
    for (let taps = 0; taps < 4; taps += 1) less.click();
    document.querySelector<HTMLAnchorElement>('nav a[href="/systems"]')!.click();
  }, HEALTH);
  await expect(page.getByRole("heading", { name: "Systems", level: 1 })).toBeVisible();
  await expect.poll(() => onServer(page, id)).toBe(start - 4);
  await sheet.open(id);
  await sheet.shows(HEALTH, start - 4);
  await sheet.saved();
});

test("a change waits for a new sign-in", async ({ context }) => {
  const { page, id, sheet, start } = await atTheTable(context);
  const cookies = await context.cookies();
  await context.clearCookies();
  await sheet.less(HEALTH).click();
  await expect(sheet.status).toHaveText("Sign in again to continue");
  await expect(page.getByText("You are offline")).toBeHidden();
  await sheet.shows(HEALTH, start - 1);
  await context.addCookies(cookies);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await sheet.saved();
  expect(await onServer(page, id)).toBe(start - 1);
});

test("signing out names what would be lost, and removes what the device kept", async ({ context }) => {
  const { page, sheet } = await atTheTable(context);
  const databases = () => page.evaluate(async () => (await indexedDB.databases()).length);
  expect(await databases()).toBe(1);
  await page.route(ADJUST, (route) => route.abort());
  await sheet.less(HEALTH).click();
  await expect(sheet.status).not.toHaveText("Saved");

  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("1 change has not reached the server and will be lost");
  await dialog.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Welcome to Sweetroll" })).toBeVisible();
  await expect.poll(databases).toBe(0);
});
