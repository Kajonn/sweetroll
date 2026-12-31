import { expect, expectDrawnWell, signedIn, someone, test } from "../support/app.ts";
import { api, trailCharacter } from "../support/data.ts";
import { keptBy } from "../support/kept.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { colorsAt, fogAt, pair, scene, show, shownMap, shownTokens, tokenAt } from "../support/scenes.ts";
import { sheetOf } from "../support/sheet.ts";
import { campaign } from "../support/table.ts";

// A screen at the table: what it shows, what it never gets, and when it goes dark.

test("a display follows the scene of the campaign, and gets nothing that players do not see", async ({
  context,
  device,
}) => {
  const gm = await signedIn(context, someone());
  const id = await campaign(gm, { title: "The Ninth Gate" });
  const mill = await scene(gm, id, "Old mill");
  const cave = await scene(gm, id, "Cave", "sand");
  await fogAt(gm, mill, [0.3, 0.5], 0.2);
  await fogAt(gm, cave, [0.5, 0.5]);
  await tokenAt(gm, mill, "Rowan", [0.3, 0.5]);
  await tokenAt(gm, mill, "Ghost", [0.3, 0.6], { visible: false });
  await tokenAt(gm, mill, "Lurker", [0.9, 0.9]);

  const screen = await device();
  const display = await screen.newPage();
  const asked: { path: string; cookie: string | undefined }[] = [];
  display.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/")) asked.push({ path: pathname, cookie: request.headers().cookie });
  });
  await pair(gm, id, display);
  await expect(display.getByText("It shows a scene as soon as the GM does.")).toBeVisible();
  await show(gm, id, mill);
  await expect(shownMap(display)).toBeVisible();
  await expect(shownTokens(display).getByRole("listitem")).toHaveText(["RRowan"]);
  expect(await colorsAt(display, [0.3, 0.5], [0.9, 0.9])).toEqual(["blue", "dark"]);

  // Nothing but what its own secret is good for, and nothing kept but the secret.
  const { displayId, secret } = JSON.parse(
    (await display.evaluate(() => sessionStorage.getItem("sweetroll.display"))) ?? "{}",
  );
  // At a start the app looks whether someone is signed in, who would have to go first.
  const own = new RegExp(`^/api/v1/(session$|displays/(redeem|${displayId}/))`);
  const others = () => asked.filter(({ path, cookie }) => !own.test(path) || cookie !== undefined);
  expect(others()).toEqual([]);
  const headers = { "x-display-secret": secret };
  const heard = await display.evaluate(
    async ({ path, headers }) => {
      const { body } = await fetch(path, { headers, credentials: "omit" });
      const { value } = (await body?.getReader().read()) ?? {};
      return new TextDecoder().decode(value);
    },
    { path: `/api/v1/displays/${displayId}/events`, headers },
  );
  expect(heard).toContain("Rowan");
  for (const hidden of ["Ghost", "Lurker", "Old mill", "The Ninth Gate", "backgroundFileId"])
    expect(heard).not.toContain(hidden);
  const { backgroundFileId } = await api<{ backgroundFileId: string }>(gm, "GET", `/scenes/${mill}`);
  for (const path of [`/campaigns/${id}/images/${backgroundFileId}/original`, `/scenes/${mill}`])
    expect((await screen.request.get(`/api/v1${path}`, { headers })).status()).toBe(401);
  expect(await screen.cookies()).toEqual([]);
  expect(await keptBy(display)).not.toMatch(/Rowan|mill|Ninth/);
  expect(await display.evaluate(async () => [Object.keys(sessionStorage), await caches.keys()])).toEqual([
    ["sweetroll.display"],
    [],
  ]);

  // Another scene, without anything of the one before.
  await show(gm, id, cave);
  await expect.poll(() => colorsAt(display, [0.9, 0.9])).toEqual(["sand"]);
  await expect(shownTokens(display).getByRole("listitem")).toHaveCount(0);
  await display.reload();
  await expect.poll(() => colorsAt(display, [0.9, 0.9])).toEqual(["sand"]);
  expect(others()).toEqual([]);
  await show(gm, id, null);
  await expect(display.getByText("This display is connected")).toBeVisible();
  await expect(shownMap(display)).toHaveCount(0);
});

for (const width of WIDTHS)
  test(`a display goes dark without a connection, and for good when a GM says so, at ${width} px`, async ({
    context,
    device,
  }) => {
    const gm = await signedIn(context, someone());
    const viewport = { width, height: HEIGHTS[width] };
    await gm.setViewportSize(viewport);
    const id = await campaign(gm);
    const mill = await scene(gm, id, "Old mill");
    await fogAt(gm, mill, [0.5, 0.5]);
    await tokenAt(gm, mill, "Rowan the Grey, warden of the northern pass", [0.5, 0.5], { size: 0.05 });
    await show(gm, id, mill);
    const screen = await device({ viewport });
    const display = await screen.newPage();
    await pair(gm, id, display);
    await expect(shownTokens(display).getByRole("listitem")).toHaveCount(1);
    await expectDrawnWell(display);

    await screen.setOffline(true);
    await expect(display.getByText("The connection is lost")).toBeVisible();
    await expect(shownMap(display)).toHaveCount(0);
    await expect(display.getByText("Rowan")).toHaveCount(0);
    await expectDrawnWell(display);
    await screen.setOffline(false);
    await expect(shownMap(display)).toBeVisible();

    await gm.goto(`/campaigns/${id}/displays`);
    await expect(gm.getByRole("link", { name: "Old mill" })).toBeVisible();
    await gm.getByRole("button", { name: /^Disconnect the display from/ }).click();
    await expect(gm.getByText("No display is connected")).toBeVisible();
    await expect(display.getByText("This display is disconnected")).toBeVisible();
    await expect(shownMap(display)).toHaveCount(0);
    await expectDrawnWell(display);
    // The old secret is good for nothing, also after a new start.
    await display.reload();
    await expect(display.getByText("This display is disconnected")).toBeVisible();
    await display.getByRole("button", { name: "Enter a code" }).click();
    await expect(display.getByRole("textbox", { name: "Display code" })).toBeVisible();
    await gm.getByRole("button", { name: "Stop showing “Old mill”" }).click();
    await expect(gm.getByText("Displays stay dark until you show a scene.")).toBeVisible();
  });

test("a code that does not work says so", async ({ device }) => {
  const display = await (await device()).newPage();
  await display.goto("/display");
  const connect = display.getByRole("button", { name: "Connect" });
  await connect.click();
  await expect(display.getByText("Enter the code.")).toBeVisible();
  await display.getByRole("textbox", { name: "Display code" }).fill("ABCD 2345");
  await connect.click();
  await expect(display.getByText("This code does not work.", { exact: false })).toBeVisible();
});

test("whoever is signed in on a device leaves it before it shows scenes", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const id = await campaign(gm);
  const { code } = await api<{ code: string }>(gm, "POST", `/campaigns/${id}/display-codes`);

  const tablet = await device();
  const player = someone();
  const page = await signedIn(tablet, player);
  const characterId = await trailCharacter(page);
  const sheet = sheetOf(page);
  await sheet.open(characterId);
  await sheet.saved();
  expect(await keptBy(page)).toContain("Rowan");

  await page.goto("/display");
  await expect(page.getByText("You will be signed out on this device")).toBeVisible();
  await page.getByRole("textbox", { name: "Display code" }).fill(code);
  await page.getByRole("button", { name: "Sign out and connect" }).click();
  await expect(page.getByText("This display is connected")).toBeVisible();
  const kept = await keptBy(page);
  expect(kept).not.toContain("Rowan");
  expect(kept).not.toContain(player.name);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Welcome to Sweetroll" })).toBeVisible();
});
