import { CheckField, Choices, SelectField } from "../../../design/Field.tsx";
import { texts } from "../../../i18n/texts.ts";
import { withAction } from "../../document/edit.ts";
import type { ActionPlace, RollAction } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";

const t = texts("rollAgainst", {
  label: "Against another character",
  hint: "In a campaign, players choose the character. Formulas can read its attributes.",
  never: "No",
  optional: "If the player chooses one",
  always: "Always",
  who: "Who it can be",
  answers: "It answers a roll of someone else",
  answersHint: "Players choose the roll, and formulas can read its total.",
});

const MOST = 9;

/** Whether a roll is made against another character, or answers the roll of one. */
export function Against({ place, action }: { place: ActionPlace; action: RollAction }) {
  const { document, edit } = useBuilder();
  const { target, respondsTo } = action;
  const set = (change: (action: RollAction) => RollAction) =>
    edit((document) =>
      withAction(document, place, (action) => (action.kind === "roll" ? change(action) : action)),
    );
  const chosen = target ? [target.entityId, ...(target.otherEntityIds ?? [])] : [];
  const setTarget = (ids: readonly string[], optional: boolean) =>
    set(({ target: _, ...rest }) => {
      const [entityId, ...otherEntityIds] = ids;
      if (entityId === undefined) return rest;
      return {
        ...rest,
        target: {
          entityId,
          ...(otherEntityIds.length > 0 && { otherEntityIds }),
          ...(optional && { optional: true as const }),
        },
      };
    });
  const { entities } = document;
  return (
    <>
      <SelectField
        label={t("label")}
        hint={t("hint")}
        value={target ? (target.optional ? "optional" : "always") : "never"}
        onChange={(event) => {
          const when = event.target.value;
          const ids = chosen.length > 0 ? chosen : entities.slice(0, MOST).map(({ id }) => id);
          setTarget(when === "never" ? [] : ids, when === "optional");
        }}
      >
        <option value="never">{t("never")}</option>
        <option value="optional">{t("optional")}</option>
        <option value="always">{t("always")}</option>
      </SelectField>
      {target && entities.length > 1 && (
        <Choices label={t("who")}>
          {entities.map(({ id, label }) => {
            const isChosen = chosen.includes(id);
            return (
              <CheckField
                key={id}
                label={label}
                checked={isChosen}
                disabled={isChosen ? chosen.length === 1 : chosen.length >= MOST}
                onChange={() =>
                  setTarget(
                    isChosen ? chosen.filter((one) => one !== id) : [...chosen, id],
                    target.optional === true,
                  )
                }
              />
            );
          })}
        </Choices>
      )}
      <CheckField
        label={t("answers")}
        hint={t("answersHint")}
        checked={respondsTo === true}
        onChange={(event) =>
          set(({ respondsTo: _, ...rest }) => (event.target.checked ? { ...rest, respondsTo: true } : rest))
        }
      />
    </>
  );
}
