import { Trash2 } from "lucide-react";
import { Button } from "../../../design/Button.tsx";
import { LongTextField, SelectField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { Notice } from "../../../design/Surface.tsx";
import { texts } from "../../../i18n/texts.ts";
import { targetOf, withCheck, withTarget } from "../../document/checks.ts";
import { removeCheck } from "../../document/remove.ts";
import { thingsFor } from "../../document/sheets.ts";
import type { Validation } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { FormulaField } from "../formula-inputs.tsx";
import { at } from "../places.ts";

const t = texts("checkEditor", {
  right: "All is well when",
  says: "What players read when it is not",
  serious: "How serious it is",
  warning: "A hint",
  error: "A mistake to put right",
  where: "Players read it at",
  whole: "The top of the sheet of {name}",
  attributes: "Attributes of {name}",
  actions: "Actions of {name}",
  delete: "Delete",
});

/** One thing that players are told when their character is not as the rules want. */
export function CheckEditor({ check, onGone }: { check: Validation; onGone: () => void }) {
  const { document, edit, findings } = useBuilder();
  const { id, expressionId, message, severity } = check;
  const target = targetOf(document, check);
  const known = document.entities.map((entity) => {
    const { attributes, actions } = thingsFor(document, entity.id);
    const named = (list: typeof attributes) =>
      list.map(({ thing, label }) => ({ value: `${entity.id}.${Object.values(thing)[1]}`, label }));
    return { entity, attributes: named(attributes), actions: named(actions) };
  });
  return (
    <div className={styles.editor}>
      {findings
        .filter((finding) => finding.to === at.check(id) && finding.expressionId === undefined)
        .map(({ message }) => (
          <Notice key={message} tone="danger" title={message} />
        ))}
      <FormulaField
        label={t("right")}
        expressionId={expressionId}
        use={{ kind: "check", validationId: id }}
      />
      <LongTextField
        label={t("says")}
        rows={2}
        maxLength={2000}
        value={message}
        onChange={(event) => {
          const message = event.target.value;
          edit((document) => withCheck(document, id, (check) => ({ ...check, message })), `${id} message`);
        }}
      />
      <SelectField
        label={t("serious")}
        value={severity}
        onChange={(event) => {
          const severity = event.target.value as Validation["severity"];
          edit((document) => withCheck(document, id, (check) => ({ ...check, severity })));
        }}
      >
        <option value="warning">{t("warning")}</option>
        <option value="error">{t("error")}</option>
      </SelectField>
      <SelectField
        label={t("where")}
        value={target}
        onChange={(event) => edit((document) => withTarget(document, id, event.target.value))}
      >
        {known.map(({ entity: { id, label: name }, attributes, actions }) => [
          <option key={id} value={`${id}.${id}`}>
            {t("whole", { name })}
          </option>,
          ...(["attributes", "actions"] as const).map((group) => (
            <optgroup key={`${id} ${group}`} label={t(group, { name })}>
              {(group === "attributes" ? attributes : actions).map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </optgroup>
          )),
        ])}
      </SelectField>
      <Group>
        <Button
          icon={Trash2}
          onClick={() => {
            edit((document) => removeCheck(document, id));
            onGone();
          }}
        >
          {t("delete")}
        </Button>
      </Group>
    </div>
  );
}
