import { CheckField } from "../../../design/Field.tsx";
import { texts } from "../../../i18n/texts.ts";
import { hasDiceToPush, sourceOf, withPush, withPushedGroup } from "../../document/actions.ts";
import { withAction } from "../../document/edit.ts";
import { groupsOf } from "../../document/roll-terms.ts";
import type { ActionPlace, RollAction } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { AmountField, SettledField } from "../inputs.tsx";

const t = texts("rollPushes", {
  allow: "Players can push this roll",
  allowHint: "They throw some of the dice again, once they have seen the result.",
  cannot: "Only dice that are added up or counted can be thrown again, and no dice of this system.",
  dice: "Dice",
  most: "How many times",
  success: "A success is a total of",
  successHint: "A roll that reaches it cannot be pushed.",
  afterSuccess: "Also after a success",
  group: "Throw {name} again",
  stay: "Sides of {name} that stay",
  stayHint: "Such as 1, 6. Dice that show them are not thrown again.",
  counted: "Sides of {name} to count",
  countedHint: "Players see how many dice show them after a push.",
  sides: "Numbers from 1 to {sides}, with commas between them.",
});

type Policy = NonNullable<RollAction["pushPolicy"]>;

/** Whether and how the dice of a roll can be thrown again. */
export function Pushes({ place, action }: { place: ActionPlace; action: RollAction }) {
  const { document, edit } = useBuilder();
  const { pushPolicy: policy } = action;
  const source = sourceOf(document, place);
  const possible = hasDiceToPush(source);
  const set = (change: (policy: Policy) => Policy, about?: string) =>
    edit(
      (document) =>
        withAction(document, place, (action) =>
          action.kind === "roll" && action.pushPolicy
            ? { ...action, pushPolicy: change(action.pushPolicy) }
            : action,
        ),
      about && `${place.templateId} ${place.actionId} push ${about}`,
    );
  const setGroup = (groupId: string, change: Partial<Policy["groups"][number]>) =>
    set((policy) => ({
      ...policy,
      groups: policy.groups.map((group) => (group.groupId === groupId ? { ...group, ...change } : group)),
    }));
  return (
    <>
      <CheckField
        label={t("allow")}
        hint={t(possible || policy ? "allowHint" : "cannot")}
        disabled={!possible && !policy}
        checked={policy !== undefined}
        onChange={(event) =>
          edit((document) => withPush(document, place, { allowed: event.target.checked, name: t("dice") }))
        }
      />
      {policy && (
        <>
          <AmountField
            label={t("most")}
            whole
            min={1}
            max={10}
            value={policy.maxAttempts}
            onChange={(maxAttempts) => set((policy) => ({ ...policy, maxAttempts }), "most")}
          />
          <AmountField
            label={t("success")}
            hint={policy.allowOnSuccess ? undefined : t("successHint")}
            value={policy.successThreshold}
            onChange={(successThreshold) => set((policy) => ({ ...policy, successThreshold }), "success")}
          />
          <CheckField
            label={t("afterSuccess")}
            checked={policy.allowOnSuccess}
            onChange={(event) => set((policy) => ({ ...policy, allowOnSuccess: event.target.checked }))}
          />
          {groupsOf(source)
            .filter(({ standard }) => standard)
            .map(({ id, label: name, sides }) => {
              const group = policy.groups.find(({ groupId }) => groupId === id);
              const check = (text: string) =>
                readSides(text, sides) === undefined ? t("sides", { sides }) : undefined;
              return (
                <div key={id} className={styles.editor}>
                  <CheckField
                    label={t("group", { name })}
                    checked={group !== undefined}
                    disabled={group !== undefined && policy.groups.length === 1}
                    onChange={(event) =>
                      edit((document) => withPushedGroup(document, place, id, event.target.checked))
                    }
                  />
                  {group && (
                    <>
                      <SettledField
                        label={t("stay", { name })}
                        hint={t("stayHint")}
                        value={group.lockedFaces.join(", ")}
                        check={check}
                        onChange={(text) => setGroup(id, { lockedFaces: readSides(text, sides) ?? [] })}
                      />
                      <SettledField
                        label={t("counted", { name })}
                        hint={t("countedHint")}
                        value={group.reportedFaces.join(", ")}
                        check={check}
                        onChange={(text) => setGroup(id, { reportedFaces: readSides(text, sides) ?? [] })}
                      />
                    </>
                  )}
                </div>
              );
            })}
        </>
      )}
    </>
  );
}

/** Reads "1, 6" as the sides of a die, or nothing when it is something else. */
function readSides(text: string, sides: number): number[] | undefined {
  const words = text.split(/[\s,;]+/).filter((word) => word !== "");
  const numbers = words.map(Number);
  const isSide = (number: number) => Number.isInteger(number) && number >= 1 && number <= sides;
  return numbers.every(isSide) ? [...new Set(numbers)].toSorted((a, b) => a - b) : undefined;
}
