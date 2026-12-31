import type { ComponentProps } from "react";
import { page } from "../../shell/pages.ts";
import type * as Dialogs from "./SheetDialogs.tsx";

// What opens on a sheet with a tap. It loads right after the sheet, which is
// on the screen earlier without it.

const load = () => import("./SheetDialogs.tsx");

export const ENTRY = page<ComponentProps<typeof Dialogs.EntryDialog>>(async () => ({
  default: (await load()).EntryDialog,
}));
export const PICKER = page<ComponentProps<typeof Dialogs.Picker>>(async () => ({
  default: (await load()).Picker,
}));
export const OPTIONS = page<ComponentProps<typeof Dialogs.ActionOptions>>(async () => ({
  default: (await load()).ActionOptions,
}));
