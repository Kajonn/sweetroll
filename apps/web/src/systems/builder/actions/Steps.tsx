import { X } from "lucide-react";
import { IconButton } from "../../../design/Button.tsx";
import { SelectField } from "../../../design/Field.tsx";
import { texts } from "../../../i18n/texts.ts";
import { type Resource, resourcesFor } from "../../document/actions.ts";
import { withAction } from "../../document/edit.ts";
import type { Action, ActionOf, ActionPlace } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { AmountField } from "../inputs.tsx";
import { AddButton } from "./AddButton.tsx";

const t = texts("resourceSteps", {
  resource: "Resource",
  gone: "Not in the system any more",
  what: "What happens",
  down: "Goes down",
  up: "Goes up",
  reset: "Starts again",
  by: "By",
  steps: "What changes",
  add: "Another resource",
  remove: "Remove {name}",
});

export type Step = Pick<ActionOf<"resourceBump">, "resourceId" | "operation">;
const MOST = 32;

/** Which resource changes, and how. */
export function StepEditor({
  step: { resourceId, operation },
  resources,
  onChange,
}: {
  step: Step;
  resources: readonly Resource[];
  onChange: (step: Step, about?: string) => void;
}) {
  const known = resources.some(({ id }) => id === resourceId);
  const amount = operation.kind === "delta" ? operation.amount : -1;
  const sign = amount < 0 ? -1 : 1;
  return (
    <div className={styles.dice}>
      <SelectField
        label={t("resource")}
        value={resourceId}
        error={known ? undefined : t("gone")}
        onChange={(event) => onChange({ resourceId: event.target.value, operation })}
      >
        {!known && <option value={resourceId}>{resourceId}</option>}
        {resources.map(({ id, label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </SelectField>
      <div className={styles.beside}>
        <SelectField
          label={t("what")}
          value={operation.kind === "reset" ? "reset" : amount < 0 ? "down" : "up"}
          onChange={(event) => {
            const chosen = event.target.value;
            const next = Math.max(1, Math.abs(amount)) * (chosen === "down" ? -1 : 1);
            onChange({
              resourceId,
              operation: chosen === "reset" ? { kind: "reset" } : { kind: "delta", amount: next },
            });
          }}
        >
          <option value="down">{t("down")}</option>
          <option value="up">{t("up")}</option>
          <option value="reset">{t("reset")}</option>
        </SelectField>
        {operation.kind === "delta" && (
          <AmountField
            label={t("by")}
            min={0}
            value={Math.abs(amount)}
            onChange={(by) =>
              onChange({ resourceId, operation: { kind: "delta", amount: by * sign } }, "amount")
            }
          />
        )}
      </div>
    </div>
  );
}

/** Several resources that change at once, such as with a rest. */
export function Steps({ place, action }: { place: ActionPlace; action: ActionOf<"resourceBatch"> }) {
  const { document, edit } = useBuilder();
  const { steps } = action;
  const resources = resourcesFor(document, place);
  const set = (change: (steps: Step[]) => Step[], about?: string) =>
    edit(
      (document) =>
        withAction(document, place, (action) =>
          action.kind === "resourceBatch"
            ? {
                ...action,
                steps: change(action.steps) as Extract<Action, { kind: "resourceBatch" }>["steps"],
              }
            : action,
        ),
      about && `${place.actionId} step ${about}`,
    );
  const next = resources.find(({ id }) => steps.every(({ resourceId }) => resourceId !== id)) ?? resources[0];
  return (
    <>
      <ul className={styles.terms} aria-label={t("steps")}>
        {steps.map((step, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a step has no name of its own; its place is what it is known by.
          <li key={index}>
            <StepEditor
              step={step}
              resources={resources}
              onChange={(step, about) =>
                set((steps) => steps.map((one, at) => (at === index ? step : one)), about && `${index}`)
              }
            />
            {steps.length > 1 && (
              <IconButton
                icon={X}
                label={t("remove", {
                  name: resources.find(({ id }) => id === step.resourceId)?.label ?? step.resourceId,
                })}
                onClick={() => set((steps) => steps.filter((_, at) => at !== index))}
              />
            )}
          </li>
        ))}
      </ul>
      {next && steps.length < MOST && (
        <AddButton
          onClick={() => set((steps) => [...steps, { resourceId: next.id, operation: { kind: "reset" } }])}
        >
          {t("add")}
        </AddButton>
      )}
    </>
  );
}
