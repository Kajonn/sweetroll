import type { SheetCommand } from "../../sync/commands.ts";
import type { ActionElement } from "../../sync/subject.ts";
import type { Shape } from "../../fields/values.ts";

type Act = Extract<SheetCommand, { kind: "act" }>;
export type Choices = Omit<Act, "kind" | "actionId" | "entryId">;
type Input = ActionElement["inputs"][number];

/** An input before a roll is typed as a field of the sheet is. */
export const inputShape = ({ label, valueType, required }: Input): Shape => ({
  label,
  kind: valueType,
  required,
});

/** Whether someone has to choose something before the action can start. */
export const mustChoose = ({ target, respondsTo, inputs }: ActionElement): boolean =>
  (target !== undefined && target.optional !== true) ||
  respondsTo === true ||
  inputs.some(({ required, default: value }) => required && (value === null || value === ""));

/** Whether anything can be chosen. At a table that is at least who sees the roll. */
export const canChoose = (action: ActionElement, atTable: boolean): boolean =>
  action.inputs.length > 0 || (atTable && action.actionKind === "roll");

/** An action against others has nobody to be against outside a campaign. */
export const needsTable = ({ target, respondsTo }: ActionElement): boolean =>
  (target !== undefined && target.optional !== true) || respondsTo === true;

export const actOn = ({ actionId, entryId }: ActionElement, choices: Choices = {}): Act => ({
  kind: "act",
  actionId,
  ...(entryId !== undefined && { entryId }),
  ...choices,
});

export const isSame = (action: ActionElement, command: SheetCommand): boolean =>
  command.kind === "act" && command.actionId === action.actionId && command.entryId === action.entryId;
