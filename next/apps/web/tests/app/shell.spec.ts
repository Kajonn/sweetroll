import { expect, expectDrawnWell, signedIn, signIn, someone, test } from "../support/app.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";

for (const width of WIDTHS) {
  test(`someone signs in, changes the theme and signs out at ${width} px`, async ({ page, device }) => {
    await page.setViewportSize({ width, height: HEIGHTS[width] });
    const faults: string[] = [];
    page.on("console", (message) => message.type() === "error" && faults.push(message.text()));
    page.on("pageerror", (error) => faults.push(error.message));
    const person = someone();

    await page.goto("/campaigns");
    await expect(page.getByRole("heading", { name: "Welcome to Sweetroll" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Code" })).toBeVisible();
    await expectDrawnWell(page);
    await signIn(page, person);
    // The address that was asked for is where the sign-in leads.
    await expect(page.getByRole("heading", { name: "Campaigns" })).toBeVisible();

    await page.getByRole("link", { name: "Account" }).click();
    await expect(page).toHaveTitle("Account – Sweetroll");
    await expect(page.getByRole("link", { name: "Account" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("button", { name: "New token" })).toBeVisible();
    await expectDrawnWell(page);

    const theme = page.locator("html");
    await expect(theme).toHaveAttribute("data-theme", "light");
    const saved = page.waitForResponse((response) => response.url().endsWith("/session/preferences"));
    await page.getByRole("combobox", { name: "Theme", exact: true }).selectOption("Dark");
    await saved;
    await expect(theme).toHaveAttribute("data-theme", "dark");
    await expectDrawnWell(page);
    await page.reload();
    await expect(theme).toHaveAttribute("data-theme", "dark");

    // The account's theme reaches the person's other device, which can differ.
    const other = await signedIn(await device(), person);
    await expect(other.locator("html")).toHaveAttribute("data-theme", "dark");
    await other.getByRole("link", { name: "Account" }).click();
    await other.getByRole("combobox", { name: "Theme on this device" }).selectOption("Light");
    await expect(other.locator("html")).toHaveAttribute("data-theme", "light");
    await other.reload();
    await expect(other.locator("html")).toHaveAttribute("data-theme", "light");

    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("heading", { name: "Welcome to Sweetroll" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Code" })).toBeVisible();
    await expect(other.getByRole("heading", { name: "Account" })).toBeVisible();
    expect(faults).toEqual([]);
  });
}

test("the app opens where someone was, and the back button works", async ({ context }) => {
  const page = await signedIn(context, someone());
  await expect(page).toHaveURL("/characters");
  await page.getByRole("link", { name: "Systems" }).click();
  await expect(page.getByRole("heading", { name: "Systems" })).toBeVisible();
  await expect(page.locator("#content")).toBeFocused();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Characters" })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Systems" })).toBeVisible();

  await page.goto("/");
  await expect(page).toHaveURL("/systems");
  await page.goto("/no/such/place");
  await expect(page.getByRole("heading", { name: "Nothing is here" })).toBeVisible();
  await page.getByRole("link", { name: "Go to your characters" }).click();
  await expect(page).toHaveURL("/characters");
});

test("a sign-in that is over asks for a new one without leaving the screen", async ({ context }) => {
  const person = someone();
  const page = await signedIn(context, person);
  await context.clearCookies();
  await page.goto("/account");
  await expect(page.getByRole("alert")).toContainText("Sign in again to continue");
  await expect(page.getByText(`Signed in as`)).toBeVisible();
  await page.getByRole("alert").getByRole("button", { name: "Sign in" }).click();
  await expectDrawnWell(page);
  await signIn(page, person);
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
});

test("signing out without a network ends on the server later", async ({ context }) => {
  const page = await signedIn(context, someone());
  await page.getByRole("link", { name: "Account" }).click();
  await expect(page.getByRole("button", { name: "New token" })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("Your data is gone from this device")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("sweetroll.account"))).toBeNull();
  await context.setOffline(false);
  await expect(page.getByText("Your data is gone from this device")).toBeHidden();
  expect((await (await page.request.get("/api/v1/session")).json()).state).toBe("anonymous");
});

test("another tab follows a sign-out", async ({ context }) => {
  const page = await signedIn(context, someone());
  const other = await context.newPage();
  await other.goto("/account");
  await other.getByRole("button", { name: "Sign out" }).click();
  await other.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Welcome to Sweetroll" })).toBeVisible();
});

test("a token is made, used and revoked", async ({ context, request }) => {
  const page = await signedIn(context, someone());
  await page.goto("/account");
  await page.getByRole("button", { name: "New token" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "New token" }).click();
  await expect(dialog.getByText("Say what it is for.")).toBeVisible();
  await dialog.getByRole("textbox", { name: "What it is for" }).fill("Dice bot");
  await dialog.getByRole("checkbox", { name: "Read and change characters" }).check();
  await expect(dialog.getByRole("checkbox", { name: "Read characters" })).toBeChecked();
  await expectDrawnWell(page);
  await dialog.getByRole("button", { name: "New token" }).click();
  const token = await dialog.getByRole("textbox", { name: "Token" }).inputValue();
  await expectDrawnWell(page);
  await dialog.getByRole("button", { name: "Done" }).click();

  const read = () => request.get("/api/v1/characters", { headers: { authorization: `Bearer ${token}` } });
  expect((await read()).status()).toBe(200);
  const row = page.getByRole("listitem").filter({ hasText: "Dice bot" });
  await expect(row).toBeVisible();
  await expectDrawnWell(page);
  await page.getByRole("button", { name: "Revoke Dice bot" }).click();
  await dialog.getByRole("button", { name: "Revoke" }).click();
  await expect(row).toBeHidden();
  expect((await read()).status()).toBe(401);
});

test("the first visit without a server says so and goes on when it is back", async ({ page }) => {
  await page.route("**/api/**", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByText("There is no connection")).toBeVisible();
  await page.unroute("**/api/**");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("textbox", { name: "Code" })).toBeVisible();
});

test("the app can be put on the home screen", async ({ context }) => {
  const page = await signedIn(context, someone());
  const manifest = await (await page.request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ name: "Sweetroll", display: "standalone", scope: "/" });
  for (const { src } of manifest.icons) expect((await page.request.get(src)).status()).toBe(200);

  const install = page.getByRole("button", { name: "Install the app" });
  await page.getByRole("link", { name: "Account" }).click();
  await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
  await expect(install).toBeHidden();
  await page.evaluate(() => {
    const offer = new Event("beforeinstallprompt");
    window.dispatchEvent(Object.assign(offer, { prompt: async () => (document.title = "asked") }));
  });
  await expectDrawnWell(page);
  await install.click();
  await expect(page).toHaveTitle("asked");
  await expect(install).toBeHidden();
});
