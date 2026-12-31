import type { Roll } from "@sweetroll/contracts";
import { texts } from "../../i18n/texts.ts";
import { cameTo } from "../../rolls/outcome.ts";
import type { Answer, SheetCommand } from "../../sync/commands.ts";
import { actionTitle, type View } from "../titles.ts";

const t = texts("result", { spoken: "{title}: {total}" });

/** What an action of a character led to. */
export type Result = {
  readonly title: string;
  readonly actionId: string;
  readonly entryId?: string | undefined;
} & (
  | { readonly roll: Roll; readonly said?: undefined }
  /** What an action says that rolls nothing. */
  | { readonly said: string; readonly roll?: undefined }
);

/** What the answer to a command has to show, when it was something to do. */
export function resultOf(
  view: View | undefined,
  command: SheetCommand,
  { roll, nominal }: Answer,
): Result | undefined {
  if (command.kind !== "act" && command.kind !== "push") return undefined;
  const { actionId, entryId } = command;
  const title = (view && actionTitle(view, actionId, entryId)) ?? roll?.output ?? "";
  if (roll) return { title, actionId, entryId, roll };
  return nominal ? { title, actionId, entryId, said: nominal.output } : undefined;
}

/** A result for people who hear the page. */
export const spoken = ({ title, roll, said }: Result): string =>
  t("spoken", { title, total: roll === undefined ? said : cameTo(roll).join(", ") });
