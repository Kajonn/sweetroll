import { Trash2 } from "lucide-react";
import { Button } from "../../../design/Button.tsx";
import { CheckField, SelectField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { More } from "../../../design/More.tsx";
import { Notice } from "../../../design/Surface.tsx";
import { texts } from "../../../i18n/texts.ts";
import { othersOfAction, resourcesFor, withOwnFormulas } from "../../document/actions.ts";
import { showOnSheet } from "../../document/add.ts";
import { actionAt, withAction } from "../../document/edit.ts";
import { hideAction, removeAction } from "../../document/remove.ts";
import type { ActionPlace, RollAction, SystemDocument } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { AmountField, NameField } from "../inputs.tsx";
import { at } from "../places.ts";
import { Against } from "./Against.tsx";
import { Bands } from "./Bands.tsx";
import { Inputs } from "./Inputs.tsx";
import { OutputText } from "./OutputText.tsx";
import { Pushes } from "./Pushes.tsx";
import { RollFormula } from "./RollFormula.tsx";
import { StepEditor, Steps } from "./Steps.tsx";

const t = texts("actionEditor", {
  shared: "{names} rolls by the same formulas",
  sharedText: "What you change in the formulas here changes there too.",
  own: "Give this one its own",
  deck: "Deck",
  cards: "How many cards",
  against: "Another character",
  pushes: "Pushes",
  text: "Text of the result",
  details: "Numbers beside the result",
  sheet: "Show it on the sheet",
  sheetOf: "Show it on the sheet of {name}",
  remove: "Delete",
});

/** Everything about one action, of the sheet or of an item. */
export function ActionEditor({ place, onGone }: { place: ActionPlace; onGone: () => void }) {
  const { document, edit, findings } = useBuilder();
  const action = actionAt(document, place);
  if (action === undefined) return null;
  const here = at.action(place);
  const others = othersOfAction(document, place).map((other) => nameOf(document, other));
  const setName = (label: string) =>
    edit(
      (document) =>
        withAction(document, place, (action) => {
          // The text of a result starts with the name until someone writes another one.
          const start = `${action.label}: `;
          if (action.kind !== "roll" || !action.outputTemplate.startsWith(start)) return { ...action, label };
          return {
            ...action,
            label,
            outputTemplate: `${label}: ${action.outputTemplate.slice(start.length)}`,
          };
        }),
      `${here} label`,
    );
  return (
    <div className={styles.editor}>
      {findings
        .filter(({ to, expressionId }) => to === here && expressionId === undefined)
        .map(({ message }) => (
          <Notice key={message} tone="danger" title={message} />
        ))}
      <NameField value={action.label} onChange={setName} />
      {others.length > 0 && (
        <Notice
          title={t("shared", { names: others.join(", ") })}
          action={
            <Button onClick={() => edit((document) => withOwnFormulas(document, place))}>{t("own")}</Button>
          }
        >
          {t("sharedText")}
        </Notice>
      )}
      {action.kind === "roll" && <Roll place={place} action={action} />}
      {action.kind === "resourceBump" && (
        <StepEditor
          step={action}
          resources={resourcesFor(document, place)}
          onChange={(step, about) =>
            edit(
              (document) =>
                withAction(document, place, (action) =>
                  action.kind === "resourceBump" ? { ...action, ...step } : action,
                ),
              about && `${here} ${about}`,
            )
          }
        />
      )}
      {action.kind === "resourceBatch" && <Steps place={place} action={action} />}
      {(action.kind === "draw" || action.kind === "shuffle") && (
        <SelectField
          label={t("deck")}
          value={action.deckId}
          onChange={(event) =>
            edit((document) =>
              withAction(document, place, (action) =>
                "deckId" in action ? { ...action, deckId: event.target.value } : action,
              ),
            )
          }
        >
          {(document.decks ?? []).map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      {action.kind === "draw" && (
        <AmountField
          label={t("cards")}
          whole
          min={1}
          max={10}
          value={action.count}
          onChange={(count) =>
            edit(
              (document) =>
                withAction(document, place, (action) =>
                  action.kind === "draw" ? { ...action, count } : action,
                ),
              `${here} count`,
            )
          }
        />
      )}
      {place.templateId === undefined && <OnSheets actionId={place.actionId} />}
      <Group>
        <Button
          icon={Trash2}
          onClick={() => {
            edit((document) => removeAction(document, place));
            onGone();
          }}
        >
          {t("remove")}
        </Button>
      </Group>
    </div>
  );
}

const nameOf = (document: SystemDocument, place: ActionPlace): string => {
  const item = document.templates.find(({ id }) => id === place.templateId)?.label;
  const name = actionAt(document, place)?.label ?? place.actionId;
  return item === undefined ? name : `${item}: ${name}`;
};

/** A roll: what is thrown and what it comes to first, and the rest for those who look for it. */
function Roll({ place, action }: { place: ActionPlace; action: RollAction }) {
  const { target, respondsTo, pushPolicy, details = [] } = action;
  const key = `${place.templateId} ${place.actionId}`;
  return (
    <>
      <RollFormula key={`${key} formula`} place={place} action={action} />
      <Bands key={`${key} outcomes`} list="outcomes" place={place} action={action} />
      <Inputs key={`${key} inputs`} place={place} action={action} />
      <div>
        <More label={t("text")}>
          <OutputText place={place} action={action} />
        </More>
        <More label={t("pushes")} open={pushPolicy !== undefined}>
          <Pushes place={place} action={action} />
        </More>
        <More label={t("against")} open={target !== undefined || respondsTo === true}>
          <Against place={place} action={action} />
        </More>
        <More label={t("details")} open={details.length > 0}>
          <Bands key={`${key} details`} list="details" place={place} action={action} />
        </More>
      </div>
    </>
  );
}

function OnSheets({ actionId }: { actionId: string }) {
  const { document, edit } = useBuilder();
  const { entities, sheets } = document;
  return entities.map(({ id, label }) => {
    const isShown = sheets.some(
      ({ targetEntityId, sections }) =>
        targetEntityId === id &&
        sections.some(({ elements }) =>
          elements.some((element) => element.kind === "action" && element.actionId === actionId),
        ),
    );
    return (
      <CheckField
        key={id}
        label={entities.length === 1 ? t("sheet") : t("sheetOf", { name: label })}
        checked={isShown}
        onChange={() =>
          edit((document) =>
            isShown
              ? hideAction(document, id, actionId)
              : showOnSheet(document, id, { kind: "action", actionId }),
          )
        }
      />
    );
  });
}
