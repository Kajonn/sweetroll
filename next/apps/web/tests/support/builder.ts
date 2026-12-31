import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import type { SystemDocumentV1 } from "@sweetroll/rules/schema";
import { expect } from "./app.ts";
import { api } from "./data.ts";

type Workspace = {
  system: { systemId: string };
  draft: { revision: number; document: SystemDocumentV1 };
};

/** The screen on which someone makes a system, by the words on it. */
export function builderOf(page: Page) {
  const dialog = page.getByRole("dialog");
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  return {
    page,
    dialog,
    button,
    preview: page.getByRole("region", { name: "Preview" }),
    field: (name: string) => page.getByRole("textbox", { name, exact: true }),
    select: (name: string) => page.getByRole("combobox", { name, exact: true }),
    /** What opens in its place when it is pressed; the preview can have the same names. */
    row: (title: string) =>
      page
        .getByRole("button", { name: new RegExp(`^${title}`) })
        .and(page.locator("[aria-expanded]:not([aria-controls])")),
    async open(systemId: string, area = "") {
      await page.goto(`/systems/${systemId}${area === "" ? "" : `/${area}`}`);
    },
    /** Goes to a part of the system, on a phone through the row of views. */
    async go(area: string) {
      const parts = page.getByRole("navigation", { name: /^Parts of the (system|extension)$/ });
      await parts.getByRole("link", { name: area, exact: true }).filter({ visible: true }).click();
    },
    async saved() {
      await expect(page.getByRole("status").filter({ hasText: /^Saved$/ })).toBeVisible();
    },
    async addKind(name: string, who = "Players") {
      await page.getByRole("button", { name: /^(Kind|Another kind) of character$/ }).click();
      await dialog.getByRole("textbox", { name: "Name" }).fill(name);
      await dialog.getByRole("combobox", { name: "Who plays it" }).selectOption(who);
      await dialog.getByRole("button", { name: "Add" }).click();
      await expect(dialog).toBeHidden();
    },
    async addAttribute(name: string, kind: string, { of = "Hero", shown = true } = {}) {
      await button(`Attribute of ${of}`).click();
      await dialog.getByRole("textbox", { name: "Name" }).fill(name);
      await dialog.getByRole("combobox", { name: "Kind" }).selectOption(kind);
      if (!shown) await dialog.getByRole("checkbox", { name: "Show it on the sheet" }).click();
      await dialog.getByRole("button", { name: "Add" }).click();
      await expect(dialog).toBeHidden();
    },
  };
}
export type BuilderScreen = ReturnType<typeof builderOf>;

/** Makes a system with this draft, or an empty one. */
export async function draftOf(
  page: Page,
  { name = "Salt and Sail", document }: { name?: string; document?: SystemDocumentV1 } = {},
): Promise<string> {
  const made = await api<Workspace>(page, "POST", "/systems", { name, idempotencyKey: randomUUID() });
  const { systemId } = made.system;
  if (document)
    await api(page, "PUT", `/systems/${systemId}/draft`, {
      document: { ...document, metadata: { ...document.metadata, name } },
      expectedRevision: made.draft.revision,
    });
  return systemId;
}

/** The draft as the server has it. */
export const savedDraft = async (page: Page, systemId: string): Promise<SystemDocumentV1> =>
  (await api<Workspace>(page, "GET", `/systems/${systemId}`)).draft.document;

/** The system that someone made last. */
export async function newestSystem(page: Page): Promise<string> {
  const { systems } = await api<{ systems: { systemId: string }[] }>(page, "GET", "/systems");
  return systems[0]?.systemId ?? "";
}
