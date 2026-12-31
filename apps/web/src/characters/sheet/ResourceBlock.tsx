import { useState } from "react";
import { Button } from "../../design/Button.tsx";
import { SelectField } from "../../design/Field.tsx";
import { Group } from "../../design/Frame.tsx";
import { Resource } from "../../design/Resource.tsx";
import { texts } from "../../i18n/texts.ts";
import type { ResourceElement } from "../../sync/subject.ts";
import { useSheet } from "./SheetContext.ts";
import { Validations } from "./Validations.tsx";

const t = texts("sheetResource", {
  roll: "Use a roll",
  choice: "{total} – {output}",
  subtract: "Subtract the roll",
  add: "Add the roll",
});

/** `dense` is for a list of characters, where several stand side by side. */
export function ResourceBlock({ resource, dense = false }: { resource: ResourceElement; dense?: boolean }) {
  const { editable, run, waiting, delayed } = useSheet();
  const { resourceId, label, value, min, step, computedMaximum, validations } = resource;
  const estimated =
    delayed && waiting.some(({ command }) => "resourceId" in command && command.resourceId === resourceId);
  return (
    <div>
      <Resource
        dense={dense}
        name={label}
        current={value.current}
        min={min}
        max={value.max}
        step={step}
        estimated={estimated}
        readOnly={!editable}
        onAdjust={(delta) => run({ kind: "adjustResource", resourceId, delta })}
        onSet={(current) => run({ kind: "setResource", resourceId, current })}
        onSetMaximum={computedMaximum ? undefined : (max) => run({ kind: "setResource", resourceId, max })}
        extra={(done) => <ApplyRoll resourceId={resourceId} done={done} />}
      />
      <Validations of={validations} />
    </div>
  );
}

/** Damage and healing that were rolled. A roll changes nothing until someone says so. */
function ApplyRoll({ resourceId, done }: { resourceId: string; done: () => void }) {
  const { play, connected, run } = useSheet();
  const rolls = play.applicableRolls;
  const [chosen, setChosen] = useState(rolls[0]?.rollId);
  const roll = rolls.find(({ rollId }) => rollId === chosen) ?? rolls[0];
  if (roll === undefined || !connected) return null;
  const { rollId, total } = roll;
  const apply = (direction: "subtract" | "add") => {
    run({ kind: "applyRoll", resourceId, rollId, total, direction });
    done();
  };
  return (
    <>
      <SelectField label={t("roll")} value={rollId} onChange={(event) => setChosen(event.target.value)}>
        {rolls.map(({ rollId, output, total }) => (
          <option key={rollId} value={rollId}>
            {t("choice", { total, output })}
          </option>
        ))}
      </SelectField>
      <Group>
        <Button onClick={() => apply("subtract")}>{t("subtract")}</Button>
        <Button onClick={() => apply("add")}>{t("add")}</Button>
      </Group>
    </>
  );
}
