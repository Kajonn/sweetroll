import { Layers, type LucideIcon, Shuffle } from "lucide-react";
import { useState } from "react";
import { Button } from "../../design/Button.tsx";
import { Group } from "../../design/Frame.tsx";
import { RollButton } from "../../design/RollButton.tsx";
import { texts } from "../../i18n/texts.ts";
import { Part } from "../../shell/pages.ts";
import type { ActionElement } from "../../sync/subject.ts";
import { actOn, canChoose, isSame, mustChoose, needsTable } from "./actions.ts";
import { OPTIONS } from "./dialogs.ts";
import { atTable, useSheet } from "./SheetContext.ts";
import { Validations } from "./Validations.tsx";

const t = texts("sheetActions", {
  campaignOnly: "Only in a campaign",
  cards: "{remaining} of {total} cards left",
});

const ICONS: Partial<Record<ActionElement["actionKind"], LucideIcon>> = { shuffle: Shuffle };

/** What a character can do. A roll starts at once; what can be chosen before it has a button of its own. */
export function Actions({ actions }: { actions: readonly ActionElement[] }) {
  const [choosing, setChoosing] = useState<string>();
  return (
    <>
      <Group>
        {actions.map((action) => (
          <ActionButton key={action.id} action={action} onOptions={() => setChoosing(action.id)} />
        ))}
      </Group>
      <Validations of={actions.flatMap(({ validations }) => validations)} />
      <Part
        page={OPTIONS}
        action={actions.find(({ id }) => id === choosing)}
        onClose={() => setChoosing(undefined)}
      />
    </>
  );
}

function ActionButton({ action, onOptions }: { action: ActionElement; onOptions: () => void }) {
  const sheet = useSheet();
  const { play, editable, connected, waiting, run } = sheet;
  const { label, actionKind } = action;
  const alone = needsTable(action) && !atTable(sheet);
  const deck = play.decks.find(({ deckId }) => deckId === action.deck?.deckId);
  const isEmpty = actionKind === "draw" && deck?.remaining === 0;
  const state = {
    disabled: !editable || !connected || alone || isEmpty,
    busy: waiting.some(({ command }) => isSame(action, command)),
  };
  const start = () => (mustChoose(action) ? onOptions() : run(actOn(action)));
  if (actionKind !== "roll" && actionKind !== "draw") {
    const icon = ICONS[actionKind];
    return (
      <Button {...state} {...(icon && { icon })} onClick={start}>
        {label}
      </Button>
    );
  }
  const hint = alone ? t("campaignOnly") : deck && t("cards", deck);
  return (
    <RollButton
      name={label}
      {...state}
      {...(actionKind === "draw" && { icon: Layers })}
      {...(hint && { hint })}
      onRoll={start}
      onOptions={canChoose(action, atTable(sheet)) ? onOptions : undefined}
    />
  );
}
