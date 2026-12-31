import { randomInt, randomUUID } from "node:crypto";
import { type BrowserContext, test as base, expect, type Page } from "@playwright/test";
import { accessibilityProblems, contrastInOtherTheme, layoutProblems, loadAxe } from "./layout.ts";

export { expect };

/** An address for each browser, so that tests do not spend each other's request budget. */
const ownAddress = () => ({
  "x-forwarded-for": `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`,
});

export type Person = { code: string; name: string };
export const someone = (): Person => {
  const name = `t${randomUUID().slice(0, 8)}`;
  return { code: `code-${name}`, name };
};

type Fixtures = {
  /** Another browser, such as a second device of the same person. */
  device: (
    options?: Parameters<import("@playwright/test").Browser["newContext"]>[0],
  ) => Promise<BrowserContext>;
};

export const test = base.extend<Fixtures>({
  // Only the tests of the worker have one; the others load the app from the server each time.
  serviceWorkers: "block",
  // Rolls show only their result. The tests of the dice themselves want movement.
  contextOptions: { reducedMotion: "reduce" },
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use) => {
    await use({ ...extraHTTPHeaders, ...ownAddress() });
  },
  device: async ({ browser, baseURL }, use) => {
    const opened: BrowserContext[] = [];
    await use(async (options = {}) => {
      const context = await browser.newContext({
        ...(baseURL === undefined ? {} : { baseURL }),
        extraHTTPHeaders: ownAddress(),
        serviceWorkers: "block",
        reducedMotion: "reduce",
        ...options,
      });
      opened.push(context);
      return context;
    });
    await Promise.all(opened.map((context) => context.close()));
  },
});

/** Signs in as a person does, on the page that is open. */
export async function signIn(page: Page, person: Person): Promise<void> {
  const code = page.getByRole("textbox", { name: "Code" });
  await code.fill(person.code);
  await code.press("Enter");
}

/** Signs in without the screen for it, for tests about something else. */
export async function signedIn(context: BrowserContext, person: Person): Promise<Page> {
  const page = await context.newPage();
  await page.goto("/");
  const response = await page.request.post("/api/dev/signin", {
    data: { code: person.code, redirectUri: "http://127.0.0.1/" },
    headers: { origin: new URL(page.url()).origin },
  });
  expect(response.ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  return page;
}

/** What is drawn now has no layout or accessibility faults, and can be read in light and dark. */
export async function expectDrawnWell(page: Page): Promise<void> {
  await loadAxe(page);
  expect([
    ...(await layoutProblems(page)),
    ...(await accessibilityProblems(page)),
    ...(await contrastInOtherTheme(page)),
  ]).toEqual([]);
}
