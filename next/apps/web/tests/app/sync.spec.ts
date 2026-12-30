import type { BrowserContext, Page, Route } from "@playwright/test";
import { expect, signedIn, someone, test } from "../support/app.ts";
import { api, character } from "../support/data.ts";

// The promises of spec/offline.md in a real browser, with its own storage,
// locks and streams, against the real server.

const ADJUST = "**/api/v1/characters/*/resources/*/adjust";
const PLAY = "**/api/v1/characters/*/play";

const status = (page: Page) => page.getByRole("status");
const health = (page: Page) => page.getByRole("status", { name: "Health" });
const less = (page: Page) => page.getByRole("button", { name: "Health -1" });
const about = (page: Page, text: string | RegExp) =>
  expect(page.getByRole("region", { name: "Bench" }).locator("p").first()).toContainText(text);

async function open(page: Page, id: string): Promise<Page> {
  await page.goto(`/bench/${id}`);
  return page;
}

/** Someone with a character whose sheet is open and can be edited. */
async function atTheTable(context: BrowserContext) {
  const page = await signedIn(context, someone());
  const id = await character(page);
  await open(page, id);
  await about(page, "Editing");
  const start = Number(await health(page).textContent());
  return { page, id, start };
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
  const { page, id, start } = await atTheTable(context);
  let reads = 0;
  await page.route(PLAY, (route) => {
    reads += 1;
    return route.continue();
  });
  await page.reload();
  await about(page, "Editing");
  await expect(status(page).first()).toHaveText("Saved");
  expect(reads).toBe(1);

  await less(page).click();
  await expect(health(page)).toHaveText(String(start - 1));
  await about(page, "0 waiting, revision 2");
  await expect.poll(() => onServer(page, id)).toBe(start - 1);

  await elsewhere(page, id, -2);
  await expect(health(page)).toHaveText(String(start - 3));

  await page
    .getByRole("button", { name: /check|roll|attack/i })
    .first()
    .click();
  await expect(page.getByRole("status", { name: "Total" })).toHaveText(/^-?\d+$/);
});

test("changes made without a network are sent when it is back", async ({ context }) => {
  const { page, id, start } = await atTheTable(context);
  await context.setOffline(true);
  await less(page).click();
  await less(page).click();
  await expect(health(page)).toHaveText(String(start - 2));
  await expect(status(page).first()).toHaveText("Changes pending");
  await about(page, "2 waiting");
  await context.setOffline(false);
  await expect(status(page).first()).toHaveText("Saved");
  expect(await onServer(page, id)).toBe(start - 2);
});

test("a change whose answer was lost happens once", async ({ context }) => {
  const { page, id, start } = await atTheTable(context);
  const lose = async (route: Route) => {
    await route.fetch();
    await route.abort();
  };
  await page.route(ADJUST, lose);
  await less(page).click();
  await expect(status(page).first()).toHaveText("Confirming the last change");
  expect(await onServer(page, id)).toBe(start - 1);
  // The page is closed before it hears of it.
  await page.unroute(ADJUST, lose);
  await page.reload();
  await expect(status(page).first()).toHaveText("Saved");
  await expect(health(page)).toHaveText(String(start - 1));
  expect(await onServer(page, id)).toBe(start - 1);
});

test("a conflict is shown and nothing is overwritten", async ({ context, device }) => {
  const person = someone();
  const page = await signedIn(context, person);
  const id = await character(page);
  await open(page, id);
  await about(page, "Editing");
  const start = Number(await health(page).textContent());
  const phone = await signedIn(await device(), person);

  await context.setOffline(true);
  await less(page).click();
  await elsewhere(phone, id, -3);
  await context.setOffline(false);
  await expect(status(page).first()).toHaveText("Needs review before continuing");
  await expect(health(page)).toHaveText(String(start - 3));
  expect(await onServer(phone, id)).toBe(start - 3);
  await page.getByRole("button", { name: "Do it anyway" }).click();
  await expect(status(page).first()).toHaveText("Saved");
  expect(await onServer(phone, id)).toBe(start - 4);
});

test("one tab edits, and the next takes over", async ({ context }) => {
  const { page, id, start } = await atTheTable(context);
  const second = await open(await context.newPage(), id);
  await about(second, "Read only: elsewhere");
  await less(second).click();
  await expect(health(second)).toHaveText(String(start));

  await page.bringToFront();
  await less(page).click();
  await expect(health(second)).toHaveText(String(start - 1));
  await page.close();
  await about(second, "Editing");
  await less(second).click();
  await expect(status(second).first()).toHaveText("Saved");
  await expect.poll(() => onServer(second, id)).toBe(start - 2);
});

test("a character that was given away disappears, also from the device", async ({ context, device }) => {
  const { page, id } = await atTheTable(context);
  const other = await signedIn(await device(), someone());
  const { user } = await api<{ user: { id: string } }>(other, "GET", "/session");
  await api(page, "POST", `/characters/${id}/ownership-transfer`, {
    toUserId: user.id,
    expectedRevision: await revisionOf(page, id),
    idempotencyKey: crypto.randomUUID(),
  });
  await expect(status(page).first()).toHaveText("This character is unavailable");
  await expect(health(page)).toBeHidden();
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
  const { page, id, start } = await atTheTable(context);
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
  await less(page).click();
  await expect(status(page).first()).toHaveText("Local storage unavailable; changes are not saved");
  await expect(health(page)).toHaveText(String(start));
  expect(await onServer(page, id)).toBe(start);
  // Reading goes on.
  await elsewhere(page, id, -2);
  await expect(health(page)).toHaveText(String(start - 2));

  await fill(false);
  await page.getByRole("button", { name: "Try saving again" }).click();
  await about(page, "Editing");
  await less(page).click();
  await expect(status(page).first()).toHaveText("Saved");
  await expect.poll(() => onServer(page, id)).toBe(start - 3);
});

test("a change waits for a new sign-in", async ({ context }) => {
  const { page, id, start } = await atTheTable(context);
  const cookies = await context.cookies();
  await context.clearCookies();
  await less(page).click();
  await expect(status(page).first()).toHaveText("Sign in again to continue");
  await expect(health(page)).toHaveText(String(start - 1));
  await context.addCookies(cookies);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(status(page).first()).toHaveText("Saved");
  expect(await onServer(page, id)).toBe(start - 1);
});

test("signing out names what would be lost, and removes what the device kept", async ({ context }) => {
  const { page } = await atTheTable(context);
  const databases = () => page.evaluate(async () => (await indexedDB.databases()).length);
  expect(await databases()).toBe(1);
  await page.route(ADJUST, (route) => route.abort());
  await less(page).click();
  await about(page, "1 waiting");

  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("1 change has not reached the server and will be lost");
  await dialog.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Welcome to Sweetroll" })).toBeVisible();
  await expect.poll(databases).toBe(0);
});
