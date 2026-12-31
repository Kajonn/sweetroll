import { expect, expectDrawnWell, someone, test } from "../support/app.ts";
import { api } from "../support/data.ts";
import { press, tabTo } from "../support/keyboard.ts";
import { HEIGHTS, WIDTHS } from "../support/layout.ts";
import { sheetOf } from "../support/sheet.ts";

// From nothing to a character that is played, on every starter system, by
// someone who never touches a mouse or a screen.

const STARTERS = [
  { system: "d20", resource: "Health", action: "Check", managed: "Proficient" },
  { system: "PbtA 2d6", resource: "Harm", action: "Make Move", checkbox: "Condition" },
  { system: "d6 success pool", resource: "Stress", action: "Test Pool" },
];

for (const width of WIDTHS)
  for (const { system, resource, action, checkbox, managed } of STARTERS)
    test(`someone starts to play ${system} with the keyboard at ${width} px`, async ({ page, context }) => {
      await page.setViewportSize({ width, height: HEIGHTS[width] });
      const sheet = sheetOf(page);
      const { button, dialog, result } = sheet;
      const nav = page.getByRole("navigation", { name: "Main" });

      await page.goto("/");
      await tabTo(page.getByRole("textbox", { name: "Code" }));
      await page.keyboard.type(someone().code);
      await page.keyboard.press("Enter");
      await expect(page.getByText("You have no characters yet")).toBeVisible();
      await press(page.getByRole("link", { name: "New" }));
      await press(page.getByRole("link", { name: system }));
      await tabTo(page.getByRole("textbox", { name: "Name" }));
      await page.keyboard.type("Rowan");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("heading", { name: "Rowan" })).toBeVisible();
      await expectDrawnWell(page);
      // What people do most is there without scrolling, also on a small phone.
      const shown = button(new RegExp(`^${resource}: .* Change$`));
      for (const control of [shown, button(action)]) await expect(control).toBeInViewport({ ratio: 1 });

      if (checkbox !== undefined) {
        await press(page.getByRole("checkbox", { name: checkbox }), "Space");
        await expect(page.getByRole("checkbox", { name: checkbox })).toBeChecked();
      }
      if (managed !== undefined) {
        await press(page.getByRole("link", { name: "Manage" }));
        const missing = page.getByRole("region", { name: "Values that are not on the sheet" });
        const box = missing.getByRole("checkbox", { name: managed });
        await press(box, "Space");
        await expect(box).toBeChecked();
        await press(page.getByRole("link", { name: "Play" }));
      }
      const start = Number((await shown.textContent())?.split("/")[0]);
      const step = start > 0 ? -1 : 1;
      await press(step < 0 ? sheet.less(resource) : sheet.more(resource));
      await sheet.shows(resource, start + step);
      await sheet.saved();

      await press(button(action));
      await expect(result(action)).toBeVisible();
      // Gone before the next roll, so that what shows then is the next one.
      const close = result(action).getByRole("button", { name: "Close" });
      await press(close);
      await expect(result(action)).toBeHidden();
      await expect(button(action)).toBeFocused();
      await press(button(`Options for ${action}`));
      await expect(dialog).toBeVisible();
      await tabTo(dialog.getByRole("textbox"));
      await page.keyboard.type("1");
      await page.keyboard.press("Enter");
      await expect(dialog).toBeHidden();
      await expect(result(action)).toBeVisible();
      await expect(button(`Options for ${action}`)).toBeFocused();
      await press(close);
      await expect(result(action)).toBeHidden();

      // The connection goes and comes, and each step counts once.
      await context.setOffline(true);
      await press(step < 0 ? sheet.more(resource) : sheet.less(resource));
      await expect(sheet.status).toHaveText("Changes pending");
      await context.setOffline(false);
      await sheet.saved();
      await sheet.shows(resource, start);
      const id = new URL(page.url()).pathname.split("/").at(-1);
      const { events } = await api<{ events: { kind: string }[] }>(page, "GET", `/characters/${id}/activity`);
      const count = (kind: string) => events.filter((event) => event.kind === kind).length;
      expect([count("character_action_executed"), count("character_resource_adjusted")]).toEqual([2, 2]);

      await press(nav.getByRole("link", { name: "Characters" }));
      await expect(page.getByRole("link", { name: "Rowan" })).toBeVisible();
      await press(nav.getByRole("link", { name: "Account" }));
      await press(button("Sign out"));
      await press(dialog.getByRole("button", { name: "Sign out" }));
      await expect(page.getByRole("heading", { name: "Welcome to Sweetroll" })).toBeVisible();
      await page.goto("/characters");
      await expect(page.getByRole("heading", { name: "Welcome to Sweetroll" })).toBeVisible();
      await expect(page.getByText("Rowan")).toBeHidden();
    });
