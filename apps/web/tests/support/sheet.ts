import type { Page } from "@playwright/test";
import { expect } from "./app.ts";

/** The sheet of a character as a person finds it: by the names on it. */
export const sheetOf = (page: Page) => {
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  return {
    page,
    button,
    /** Whether the changes have reached the server. */
    status: page.getByRole("status").first(),
    less: (resource: string) => button(`${resource}: 1 less`),
    more: (resource: string) => button(`${resource}: 1 more`),
    async open(characterId: string, search = "") {
      await page.goto(`/characters/${characterId}${search}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    },
    /** What the sheet shows of a resource, such as "7/12". */
    async shows(resource: string, value: string | number) {
      const wanted = String(value);
      await expect(button(new RegExp(`^${resource}: .* Change$`))).toHaveText(
        wanted.includes("/") ? wanted : new RegExp(`^${wanted}/`),
      );
    },
    async saved() {
      await expect(page.getByRole("status").first()).toHaveText("Saved");
    },
    result: (action: string) => page.getByRole("region", { name: `Result of ${action}` }),
    dialog: page.getByRole("dialog"),
  };
};
