import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../design/Button.tsx";
import { CheckField, SelectField, TextField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { SortableList } from "../../../design/Sortable.tsx";
import { texts } from "../../../i18n/texts.ts";
import { addInput, FIRST_VALUE, type Input, type InputType, removeInput } from "../../document/actions.ts";
import { changed, moved, withAction } from "../../document/edit.ts";
import { idsOf } from "../../document/ids.ts";
import { renameInput } from "../../document/rename.ts";
import type { ActionPlace, RollAction } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";
import { AmountField, IdentifierField, NameField } from "../inputs.tsx";
import { EditedRow } from "./Bands.tsx";
import { PartOf } from "./PartOf.tsx";

const t = texts("rollInputs", {
  title: "Choices before the roll",
  hint: "Players are asked for these each time, such as an advantage or a bonus.",
  add: "Choice",
  fresh: "Choice {number}",
  kind: "Kind",
  boolean: "Yes or no",
  integer: "Whole number",
  decimal: "Decimal number",
  text: "Text",
  start: "Starts at",
  startText: "Starts with",
  startOn: "Starts as yes",
  required: "Players have to answer it",
  remove: "Delete",
});

const KINDS: readonly InputType[] = ["boolean", "integer", "decimal", "text"];
const MOST = 32;

/** What players are asked before they roll. */
export function Inputs({ place, action }: { place: ActionPlace; action: RollAction }) {
  const { edit } = useBuilder();
  const [open, setOpen] = useState<string>();
  const { inputs } = action;
  const setInputs = (change: (inputs: Input[]) => Input[], about?: string) =>
    edit(
      (document) =>
        withAction(document, place, (action) =>
          action.kind === "roll" ? { ...action, inputs: change(action.inputs) } : action,
        ),
      about,
    );
  const add = () => {
    let made = "";
    edit((document) => {
      const name = t("fresh", { number: inputs.length + 1 });
      const next = addInput(document, place, { name, valueType: "boolean" });
      made = next.inputId;
      return next.document;
    });
    setOpen(made);
  };
  return (
    <PartOf title={t("title")} hint={t("hint")} add={t("add")} onAdd={inputs.length < MOST && add}>
      {inputs.length > 0 && (
        <SortableList
          label={t("title")}
          items={inputs}
          name={({ label }) => label}
          onMove={(from, to) => setInputs((inputs) => moved(inputs, from, to))}
        >
          {(input, handle) => (
            <EditedRow
              key={input.id}
              title={input.label}
              detail={t(input.valueType)}
              handle={handle}
              isOpen={open === input.id}
              onOpen={(open) => setOpen(open ? input.id : undefined)}
            >
              <InputEditor
                input={input}
                onChange={(change, about) =>
                  setInputs(
                    (inputs) => changed(inputs, input.id, (one) => ({ ...one, ...change })),
                    about && `${place.templateId} ${place.actionId} ${input.id} ${about}`,
                  )
                }
              />
              <IdentifierField
                value={input.id}
                taken={idsOf(inputs)}
                onChange={(to) => {
                  edit((document) => renameInput(document, place, { from: input.id, to }));
                  setOpen(to);
                }}
              />
              <Group>
                <Button
                  icon={Trash2}
                  onClick={() => {
                    edit((document) => removeInput(document, place, input.id));
                    setOpen(undefined);
                  }}
                >
                  {t("remove")}
                </Button>
              </Group>
            </EditedRow>
          )}
        </SortableList>
      )}
    </PartOf>
  );
}

function InputEditor({
  input,
  onChange,
}: {
  input: Input;
  onChange: (change: Partial<Input>, about?: string) => void;
}) {
  const { label, valueType, required } = input;
  const start = input.default;
  return (
    <>
      <NameField value={label} onChange={(label) => onChange({ label }, "label")} />
      <SelectField
        label={t("kind")}
        value={valueType}
        onChange={(event) => {
          const valueType = event.target.value as InputType;
          onChange({ valueType, default: FIRST_VALUE[valueType] });
        }}
      >
        {KINDS.map((kind) => (
          <option key={kind} value={kind}>
            {t(kind)}
          </option>
        ))}
      </SelectField>
      {valueType === "boolean" && (
        <CheckField
          label={t("startOn")}
          checked={start === true}
          onChange={(event) => onChange({ default: event.target.checked })}
        />
      )}
      {valueType === "text" && (
        <TextField
          label={t("startText")}
          value={String(start ?? "")}
          maxLength={200}
          autoComplete="off"
          onChange={(event) => onChange({ default: event.target.value }, "default")}
        />
      )}
      {(valueType === "integer" || valueType === "decimal") && (
        <AmountField
          label={t("start")}
          whole={valueType === "integer"}
          value={typeof start === "number" ? start : 0}
          onChange={(value) => onChange({ default: value }, "default")}
        />
      )}
      {valueType !== "boolean" && (
        <CheckField
          label={t("required")}
          checked={required}
          onChange={(event) => onChange({ required: event.target.checked })}
        />
      )}
    </>
  );
}
