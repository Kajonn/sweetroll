import type { Page } from "@playwright/test";
import { expect, signedIn, someone, test } from "../support/app.ts";
import { character } from "../support/data.ts";

// The app on a device that has opened it before.

test.use({ serviceWorkers: "allow" });

const installed = (page: Page) =>
  page.evaluate(async () => (await navigator.serviceWorker.ready).active !== null);
const heading = (page: Page, name: string) => page.getByRole("heading", { name });

test("the app opens and works without a network", async ({ context }) => {
  const page = await signedIn(context, someone());
  const id = await character(page);
  await page.goto(`/bench/${id}`);
  const health = page.getByRole("status", { name: "Health" });
  const start = Number(await health.textContent());
  await installed(page);

  await context.setOffline(true);
  await page.goto("/account");
  await expect(heading(page, "Account")).toBeVisible();
  await expect(page.getByText("Signed in as")).toBeVisible();
  await page.getByRole("link", { name: "Systems" }).click();
  await expect(heading(page, "Systems")).toBeVisible();

  await page.goto(`/bench/${id}`);
  await page.getByRole("button", { name: "Health -1" }).click();
  await expect(health).toHaveText(String(start - 1));
  await expect(page.getByText("Changes pending")).toBeVisible();
  await page.reload();
  await expect(health).toHaveText(String(start - 1));
  await context.setOffline(false);
  await expect(page.getByText("Saved")).toBeVisible();

  // The worker keeps files of the app, and nothing that someone did in it.
  const kept = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys())
      for (const { url } of await (await caches.open(name)).keys()) urls.push(new URL(url).pathname);
    return urls;
  });
  expect(kept).toContain("/index.html");
  expect(kept.filter((path) => path.startsWith("/api"))).toEqual([]);
});

test("a new version takes over between two screens", async ({ context }) => {
  const page = await signedIn(context, someone());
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
  await page.reload();
  const running = () => page.evaluate(() => navigator.serviceWorker.controller?.scriptURL);
  const waiting = () => page.evaluate(async () => (await navigator.serviceWorker.ready).waiting?.scriptURL);
  await expect.poll(waiting, { timeout: 10_000 }).toContain("?next");
  expect(await running()).toMatch(/sw\.js$/);

  await Promise.all([page.waitForEvent("load"), page.getByRole("link", { name: "Systems" }).click()]);
  expect(await running()).toContain("?next");
  await expect(heading(page, "Systems")).toBeVisible();
  const kept = await page.evaluate(() => caches.keys());
  expect(kept).toContain("of something else");
  expect(kept).not.toContain("sweetroll.app.old");
});
