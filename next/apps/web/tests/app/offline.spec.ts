import type { Page } from "@playwright/test";
import { expect, signedIn, someone, test } from "../support/app.ts";
import { character } from "../support/data.ts";
import { sheetOf } from "../support/sheet.ts";

// The app on a device that has opened it before.

test.use({ serviceWorkers: "allow" });

const installed = (page: Page) =>
  page.evaluate(async () => (await navigator.serviceWorker.ready).active !== null);
const heading = (page: Page, name: string) => page.getByRole("heading", { name });

test("the app opens and works without a network", async ({ context }) => {
  const page = await signedIn(context, someone());
  const id = await character(page);
  const sheet = sheetOf(page);
  await sheet.open(id);
  const health = page.getByRole("button", { name: /^Health: .* Change$/ });
  const start = Number((await health.textContent())?.split("/")[0]);
  await installed(page);

  await context.setOffline(true);
  await page.goto("/account");
  await expect(heading(page, "Account")).toBeVisible();
  await expect(page.getByText("Signed in as")).toBeVisible();
  await page.getByRole("link", { name: "Systems" }).click();
  await expect(page.getByRole("heading", { name: "Systems", exact: true })).toBeVisible();

  await sheet.open(id);
  await sheet.less("Health").click();
  await sheet.shows("Health", start - 1);
  await expect(sheet.status).toHaveText("Changes pending");
  await page.reload();
  await sheet.shows("Health", start - 1);
  await context.setOffline(false);
  await sheet.saved();

  // The worker keeps files of the app, and nothing that someone did in it.
  const kept = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys())
      for (const { url } of await (await caches.open(name)).keys()) urls.push(new URL(url).pathname);
    return urls;
  });
  expect(kept).toContain("/index.html");
  expect(kept.filter((path) => path.startsWith("/api"))).toEqual([]);
  // Dice fall only with a connection, so nobody waits for them to be kept.
  expect(kept.filter((path) => /\.(wasm|bin)$|\/worker-/.test(path))).toEqual([]);
});

test("a new version takes over between two screens, and what waits is sent once", async ({ context }) => {
  const page = await signedIn(context, someone());
  const id = await character(page);
  const sheet = sheetOf(page);
  await installed(page);
  await page.evaluate(async () => {
    await caches.open("sweetroll.app.old");
    await caches.open("of something else");
  });
  // A worker at another address is what a new build looks like to the browser.
  await page.addInitScript(() => {
    const register = ServiceWorkerContainer.prototype.register;
    ServiceWorkerContainer.prototype.register = function (address, options) {
      return register.call(this, `${address}?next`, options);
    };
  });
  await sheet.open(id);
  const running = () => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL);
  const waiting = () => page.evaluate(async () => (await navigator.serviceWorker.ready).waiting?.scriptURL);
  await expect.poll(waiting, { timeout: 10_000 }).toContain("?next");
  expect(await running()).toMatch(/sw\.js$/);

  // The answer to a change is lost, so it waits while the app is replaced.
  const health = page.getByRole("button", { name: /^Health: .* Change$/ });
  const start = Number((await health.textContent())?.split("/")[0]);
  await page.route("**/adjust", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await sheet.less("Health").click();
  await expect(sheet.status).toHaveText("Confirming the last change");
  await Promise.all([page.waitForEvent("load"), page.getByRole("link", { name: "Systems" }).click()]);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  expect(await running()).toContain("?next");
  await expect(page.getByRole("heading", { name: "Systems", exact: true })).toBeVisible();
  const kept = await page.evaluate(() => caches.keys());
  expect(kept).toContain("of something else");
  expect(kept).not.toContain("sweetroll.app.old");
  await sheet.open(id);
  await sheet.saved();
  await sheet.shows("Health", start - 1);
});
