import { expect, signedIn, someone, test } from "../support/app.ts";
import { builderOf, draftOf } from "../support/builder.ts";
import { characterOn, publish } from "../support/data.ts";
import { expectAsKept } from "../support/pictures.ts";
import { sheetOf } from "../support/sheet.ts";
import { campaign, characterIn, join } from "../support/table.ts";
import { trailDocument } from "../support/trail.ts";

// Pictures of the screens that people see most, to notice a change that nobody
// meant. After one that was meant: npm run pictures -w @sweetroll/web

// The pictures need a style of their own, which the app does not allow.
test.use({ bypassCSP: true, viewport: { width: 1280, height: 900 } });

test("the systems of a person", async ({ context }) => {
  const page = await signedIn(context, someone());
  await publish(page, trailDocument);
  await draftOf(page);
  await page.goto("/systems");
  await expect(page.getByText("Salt and Sail")).toBeVisible();
  await expectAsKept(page, "systems");
});

test("the builder, its preview and publishing", async ({ context }) => {
  const page = await signedIn(context, someone());
  const builder = builderOf(page);
  const systemId = await draftOf(page, { name: "Winter Trail", document: trailDocument });
  await builder.open(systemId, "attributes");
  await builder.row("Might").click();
  await expect(builder.field("Starts at")).toBeVisible();
  await expect(builder.preview.getByRole("button", { name: "Test Might", exact: true })).toBeVisible();
  await expectAsKept(page, "builder");
  await page.setViewportSize({ width: 1280, height: 900 });
  await builder.button("Publish").click();
  await expect(builder.dialog.getByRole("textbox", { name: "What is new" })).toBeVisible();
  await expectAsKept(page, "publish");
});

test("a draft that was changed somewhere else", async ({ context, device }) => {
  const person = someone();
  const here = builderOf(await signedIn(context, person));
  const there = builderOf(await signedIn(await device(), person));
  const systemId = await draftOf(here.page);
  await here.open(systemId);
  await expect(here.field("Name")).toHaveValue("Salt and Sail");
  await there.open(systemId);
  await there.field("What it is for").fill("From there");
  await there.saved();
  await here.field("What it is for").fill("From here");
  await expect(here.dialog).toContainText("The draft was changed somewhere else");
  await expectAsKept(here.page, "conflict");
});

for (const theme of ["light", "dark"] as const)
  test(`a sheet with a result, ${theme}`, async ({ context }) => {
    const page = await signedIn(context, someone());
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    const sheet = sheetOf(page);
    await sheet.open(await characterOn(page, await publish(page, trailDocument)));
    await sheet.button("Test Might").click();
    await expect(sheet.result("Test Might")).toBeVisible();
    await sheet.saved();
    await expectAsKept(page, `sheet-${theme}`);
  });

test("the session of a GM", async ({ context, device }) => {
  const gm = await signedIn(context, someone());
  const mika = someone();
  const player = await signedIn(await device(), mika);
  const id = await campaign(gm);
  await join(gm, player, id);
  await characterIn(player, id, "Rowan");
  await characterIn(gm, id, "Marsh hound");
  await gm.goto(`/campaigns/${id}`);
  await expect(gm.getByRole("link", { name: "Rowan" })).toBeVisible();
  await expect(gm.getByRole("link", { name: "Marsh hound" })).toBeVisible();
  await expectAsKept(gm, "session", [gm.getByText(mika.name)]);
});
