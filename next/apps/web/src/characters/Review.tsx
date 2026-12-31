import { Button } from "../design/Button.tsx";
import { Dialog } from "../design/Overlay.tsx";
import { valueText } from "../fields/values.ts";
import { formatNumber, texts } from "../i18n/texts.ts";
import type { SheetCommand } from "../sync/commands.ts";
import type { Queued } from "../sync/record.ts";
import { type Subject, subjectOf } from "../sync/subject.ts";
import type { CharacterPlay } from "@sweetroll/contracts";

const t = texts("review", {
  elsewhere: "{name} was changed somewhere else",
  elsewhereCharacter: "This character was changed somewhere else",
  refused: "{name} could not be changed",
  refusedAdd: "{name} could not be added",
  refusedAct: "{name} did not work",
  refusedCharacter: "The last change was refused",
  wasThen: "It was {seen} then. It is {now} now.",
  isNow: "It is {now} now.",
  keep: "Keep {now}",
  leave: "Leave it as it is",
  forget: "Forget it",
  again: "Try again",
  took: "You took {amount} from {name}.",
  added: "You added {amount} to {name}.",
  takeFrom: "Take {amount} from {now}",
  addTo: "Add {amount} to {now}",
  set: "You set {name} to {value}.",
  setTo: "Set to {value}",
  setMaximum: "You set the maximum of {name} to {value}.",
  add: "You added “{name}”.",
  addAnyway: "Add it",
  update: "You changed “{name}”.",
  updateAnyway: "Change it",
  remove: "You removed “{name}”.",
  removeAnyway: "Remove it",
  act: "You chose “{name}”. Nothing was rolled yet.",
  actAnyway: "Do it now",
  something: "something",
  ofCharacter: "{character}: {title}",
});

const REFUSED: Partial<Record<SheetCommand["kind"], "refusedAdd">> = { addEntry: "refusedAdd" };

type Words = {
  readonly did: string;
  readonly anyway: string;
  /** It was something to do, and not a change of a value. */
  readonly acted?: boolean;
};

/** What was asked for, and what a second try would do to the sheet as it is now. */
export function wordsOf(command: SheetCommand, { label: name, value, field }: Subject): Words {
  const now = typeof value === "number" ? formatNumber(value) : "";
  const changedBy = (delta: number): Words => {
    const amount = Math.abs(delta);
    return delta < 0
      ? { did: t("took", { amount, name }), anyway: t("takeFrom", { amount, now }) }
      : { did: t("added", { amount, name }), anyway: t("addTo", { amount, now }) };
  };
  switch (command.kind) {
    case "setField": {
      const text = valueText(field?.constraints ?? {}, command.value);
      return { did: t("set", { name, value: text }), anyway: t("setTo", { value: text }) };
    }
    case "setResource": {
      const { current, max = 0 } = command;
      const text = formatNumber(current ?? max);
      const did = t(current === undefined ? "setMaximum" : "set", { name, value: text });
      return { did, anyway: t("setTo", { value: text }) };
    }
    case "bumpResource":
      return changedBy(command.direction === "up" ? 1 : -1);
    case "adjustResource":
      return changedBy(command.delta);
    case "applyRoll":
      return changedBy(command.direction === "add" ? command.total : -command.total);
    case "addEntry":
      return { did: t("add", { name }), anyway: t("addAnyway") };
    case "updateEntry":
      return { did: t("update", { name }), anyway: t("updateAnyway") };
    case "removeEntry":
      return { did: t("remove", { name }), anyway: t("removeAnyway") };
    default:
      return { did: t("act", { name }), anyway: t("actAnyway"), acted: true };
  }
}

/** Asks what becomes of a change that the server refused. Later ones wait until then. */
export default function Review({
  queued,
  play,
  open,
  amongOthers = false,
  onRetry,
  onDiscard,
  onClose,
}: {
  queued: Queued | undefined;
  play: CharacterPlay;
  open: boolean;
  /** The screen shows several characters, so it says which one this is about. */
  amongOthers?: boolean;
  onRetry: (id: string) => void;
  onDiscard: (id: string) => void;
  onClose: () => void;
}) {
  if (queued?.refused === undefined) return null;
  const { id, command, seen, refused } = queued;
  const subject = subjectOf(play.view, command);
  const { did, anyway, acted } = wordsOf(command, subject ?? { label: t("something") });
  const shown = (value: Subject["value"]) => valueText(subject?.field?.constraints ?? {}, value);
  const now = subject?.value === undefined ? undefined : shown(subject.value);
  const changed = refused.reason === "changed";
  const name = subject?.label;
  const title =
    name === undefined
      ? t(changed ? "elsewhereCharacter" : "refusedCharacter")
      : t(changed ? "elsewhere" : (REFUSED[command.kind] ?? (acted ? "refusedAct" : "refused")), { name });
  return (
    <Dialog
      title={amongOthers ? t("ofCharacter", { character: play.character.name, title }) : title}
      open={open}
      onClose={onClose}
      actions={
        <>
          <Button onClick={() => onDiscard(id)}>
            {!changed ? t("forget") : now === undefined ? t("leave") : t("keep", { now })}
          </Button>
          <Button look="primary" onClick={() => onRetry(id)}>
            {changed ? anyway : t("again")}
          </Button>
        </>
      }
    >
      <p>
        {did}{" "}
        {changed &&
          now !== undefined &&
          (seen === undefined ? t("isNow", { now }) : t("wasThen", { seen: shown(seen), now }))}
      </p>
      {!changed && <p>{refused.message}</p>}
    </Dialog>
  );
}
