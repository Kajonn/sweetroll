import { Plus, X } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { Button, IconButton } from "../../design/Button.tsx";
import { CheckField, Choices, LongTextField, SelectField, TextField } from "../../design/Field.tsx";
import { Group } from "../../design/Frame.tsx";
import { texts } from "../../i18n/texts.ts";
import { changed, withField, without } from "../document/edit.ts";
import { idFor, idsOf } from "../document/ids.ts";
import { numberLimits, resourceLimits } from "../document/limits.ts";
import { changeMaximum, changeOptions, changeValueType } from "../document/kinds.ts";
import type { Field, FieldOf, Owner, ValueType } from "../document/types.ts";
import { optionsOf } from "../document/words.ts";
import { useBuilder } from "./BuilderContext.ts";
import styles from "./builder.module.css";
import { FormulaField } from "./formula-inputs.tsx";
import { AmountField, NameField } from "./inputs.tsx";

const t = texts("attributeSettings", {
  lowest: "Lowest",
  highest: "Highest",
  most: "Never more than",
  raised: "Players can raise it to",
  starts: "Starts at",
  startsOn: "Starts as yes",
  startsAs: "Starts as",
  startsWith: "Starts with",
  nothing: "Nothing",
  step: "In steps of",
  needed: "It must be filled in",
  shortest: "Fewest characters",
  longest: "Most characters",
  gives: "What it gives",
  number: "A number",
  text: "Text",
  boolean: "Yes or no",
  from: "Choices",
  own: "A list of their own",
  table: "The rows of {table}",
  choice: "Choice {number}",
  removeChoice: "Remove {name}",
  another: "Another choice",
  add: "Add",
  highestIs: "Highest value",
  fixed: "A number",
  calculated: "A formula",
  full: "New characters start at the highest",
  resets: "A reset goes to",
  toMax: "The highest",
  toMin: "The lowest",
  counts: "It counts how many there are",
  countsHint: "The number of the item is multiplied with it in sums.",
  picture: "A picture has no settings.",
});

const LONG = 200;

export type SetField = (change: Partial<Field>, about?: string) => void;

/** What this kind of attribute has to say about its value. */
export function Settings({ owner, field, set }: { owner: Owner; field: Field; set: SetField }): ReactNode {
  switch (field.kind) {
    case "integer":
    case "decimal": {
      const whole = field.kind === "integer";
      return (
        <Group>
          <AmountField
            label={t("lowest")}
            limit
            whole={whole}
            max={field.max}
            value={field.min}
            onChange={(min) => set(numberLimits(field, { min }))}
          />
          <AmountField
            label={t("highest")}
            limit
            whole={whole}
            min={field.min}
            value={field.max}
            onChange={(max) => set(numberLimits(field, { max }))}
          />
          <AmountField
            label={t("starts")}
            whole={whole}
            min={field.min}
            max={field.max}
            value={field.default}
            onChange={(value) => set({ default: value }, "default")}
          />
        </Group>
      );
    }
    case "text": {
      const { default: value, maxLength } = field;
      const Input = maxLength > LONG ? LongTextField : TextField;
      return (
        <>
          <Input
            label={t("startsAs")}
            value={value}
            maxLength={maxLength}
            onChange={(event) => set({ default: event.target.value }, "default")}
          />
          <AmountField
            label={t("longest")}
            limit
            whole
            min={1}
            max={10_000}
            value={maxLength}
            onChange={(maxLength) => set({ maxLength, default: value.slice(0, maxLength) })}
          />
        </>
      );
    }
    case "boolean":
      return (
        <CheckField
          label={t("startsOn")}
          checked={field.default}
          onChange={(event) => set({ default: event.target.checked })}
        />
      );
    case "singleChoice":
    case "multiChoice":
      return <ChoiceSettings owner={owner} field={field} set={set} />;
    case "resource":
      return <ResourceSettings owner={owner} field={field} set={set} />;
    case "computed":
      return <ComputedSettings owner={owner} field={field} />;
    default:
      return <p>{t("picture")}</p>;
  }
}

/** What few attributes need. */
export function MoreSettings({ field, set }: { field: Field; set: SetField }) {
  return (
    <>
      {"required" in field && field.kind !== "image" && (
        <CheckField
          label={t("needed")}
          checked={field.required}
          onChange={(event) => set({ required: event.target.checked })}
        />
      )}
      {field.kind === "text" && (
        <AmountField
          label={t("shortest")}
          whole
          min={0}
          max={10_000}
          value={field.minLength}
          onChange={(minLength) => set({ minLength }, "minLength")}
        />
      )}
      {(field.kind === "integer" || field.kind === "decimal" || field.kind === "resource") && (
        <AmountField
          label={t("step")}
          min={0}
          whole={field.kind === "integer"}
          value={field.step}
          onChange={(step) => step > 0 && set({ step }, "step")}
        />
      )}
      {field.kind === "resource" && (
        <SelectField
          label={t("resets")}
          value={field.resetTo}
          onChange={(event) => set({ resetTo: event.target.value as "min" | "max" })}
        >
          <option value="max">{t("toMax")}</option>
          <option value="min">{t("toMin")}</option>
        </SelectField>
      )}
    </>
  );
}

/** Which attribute of an item says how many there are of it. */
export function Counts({ owner, field }: { owner: Owner; field: Field }) {
  const { document, edit } = useBuilder();
  const counted = document.templates.find(({ id }) => id === owner.id)?.quantityFields ?? [];
  if (field.kind !== "integer" && field.kind !== "decimal") return null;
  return (
    <CheckField
      label={t("counts")}
      hint={t("countsHint")}
      checked={counted.includes(field.id)}
      onChange={(event) => {
        const { checked } = event.target;
        edit((document) => ({
          ...document,
          templates: changed(document.templates, owner.id, ({ quantityFields = [], ...rest }) => {
            const next = checked
              ? [...quantityFields, field.id]
              : quantityFields.filter((id) => id !== field.id);
            return next.length > 0 ? { ...rest, quantityFields: next } : rest;
          }),
        }));
      }}
    />
  );
}

function ComputedSettings({ owner, field }: { owner: Owner; field: FieldOf<"computed"> }) {
  const { edit } = useBuilder();
  return (
    <>
      <FormulaField expressionId={field.expressionId} use={{ kind: "computed", owner, fieldId: field.id }} />
      <SelectField
        label={t("gives")}
        value={field.valueType}
        onChange={(event) =>
          edit((document) => changeValueType(document, owner, field.id, event.target.value as ValueType))
        }
      >
        {(["number", "text", "boolean"] as const).map((type) => (
          <option key={type} value={type}>
            {t(type)}
          </option>
        ))}
      </SelectField>
    </>
  );
}

function ResourceSettings({
  owner,
  field,
  set,
}: {
  owner: Owner;
  field: FieldOf<"resource">;
  set: SetField;
}) {
  const { edit, isExtension } = useBuilder();
  const { maxExpressionId, default: value, min, max } = field;
  const calculated = maxExpressionId !== undefined;
  return (
    <>
      {!isExtension && (
        <SelectField
          label={t("highestIs")}
          value={calculated ? "formula" : "number"}
          onChange={(event) =>
            edit((document) => changeMaximum(document, owner, field.id, event.target.value === "formula"))
          }
        >
          <option value="number">{t("fixed")}</option>
          <option value="formula">{t("calculated")}</option>
        </SelectField>
      )}
      {calculated ? (
        <FormulaField
          label={t("highest")}
          expressionId={maxExpressionId}
          use={{ kind: "maximum", owner, fieldId: field.id }}
        />
      ) : (
        <AmountField
          label={t("highest")}
          limit
          min={min}
          value={value.max}
          onChange={(highest) => set(resourceLimits(field, { highest }))}
        />
      )}
      <Group>
        <AmountField
          label={t("lowest")}
          limit
          max={calculated ? max : value.max}
          value={min}
          onChange={(min) => set(resourceLimits(field, { min }))}
        />
        {!(calculated && field.startFull) && (
          <AmountField
            label={t("starts")}
            min={min}
            max={value.max}
            value={value.current}
            onChange={(current) => set({ default: { ...value, current } }, "default")}
          />
        )}
        <AmountField
          label={t(calculated ? "most" : "raised")}
          limit
          min={min}
          value={max}
          onChange={(max) => set(resourceLimits(field, { max }))}
        />
      </Group>
      {calculated && (
        <CheckField
          label={t("full")}
          checked={field.startFull === true}
          onChange={(event) => {
            const { checked } = event.target;
            edit((document) =>
              withField(document, owner, field.id, (before) => {
                if (before.kind !== "resource") return before;
                const { startFull: _, ...rest } = before;
                return checked ? { ...rest, startFull: true } : rest;
              }),
            );
          }}
        />
      )}
    </>
  );
}

function ChoiceSettings({
  owner,
  field,
  set,
}: {
  owner: Owner;
  field: FieldOf<"singleChoice"> | FieldOf<"multiChoice">;
  set: SetField;
}) {
  const { document, edit, isExtension } = useBuilder();
  const { options, optionsFrom } = field;
  const choices = optionsOf(document, field);
  const chosen = Array.isArray(field.default) ? field.default : [];
  return (
    <>
      {!isExtension && document.referenceData.length > 0 && (
        <SelectField
          label={t("from")}
          value={optionsFrom ?? ""}
          onChange={(event) =>
            edit((document) => changeOptions(document, owner, field.id, event.target.value || undefined))
          }
        >
          <option value="">{t("own")}</option>
          {document.referenceData.map(({ id, label }) => (
            <option key={id} value={id}>
              {t("table", { table: label })}
            </option>
          ))}
        </SelectField>
      )}
      {optionsFrom === undefined && (
        <OwnChoices
          options={options}
          onChange={(options, about) => {
            const ids = idsOf(options);
            const { default: value } = field;
            const kept = Array.isArray(value)
              ? value.filter((id) => ids.has(id))
              : value !== null && ids.has(value)
                ? value
                : null;
            set({ options, default: kept } as Partial<Field>, about);
          }}
        />
      )}
      {field.kind === "singleChoice" ? (
        <SelectField
          label={t("startsWith")}
          value={field.default ?? ""}
          onChange={(event) => set({ default: event.target.value === "" ? null : event.target.value })}
        >
          <option value="">{t("nothing")}</option>
          {choices.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      ) : (
        <Choices label={t("startsWith")}>
          {choices.map(({ id, label }) => (
            <CheckField
              key={id}
              label={label}
              checked={chosen.includes(id)}
              onChange={(event) =>
                set({
                  default: event.target.checked ? [...chosen, id] : chosen.filter((other) => other !== id),
                })
              }
            />
          ))}
        </Choices>
      )}
    </>
  );
}

type Option = { id: string; label: string };

/** The names of what can be chosen. A new one gets its ID from the name that it has first. */
function OwnChoices({
  options,
  onChange,
}: {
  options: readonly Option[];
  onChange: (options: Option[], about?: string) => void;
}) {
  const [name, setName] = useState("");
  const add = (event: FormEvent) => {
    event.preventDefault();
    const label = name.trim();
    if (label === "") return;
    onChange([...options, { id: idFor(label, idsOf(options), "choice"), label }]);
    setName("");
  };
  return (
    <>
      <ul className={styles.choices}>
        {options.map(({ id, label }, index) => (
          <li key={id}>
            <NameField
              label={t("choice", { number: index + 1 })}
              value={label}
              onChange={(label) =>
                onChange(
                  options.map((option) => (option.id === id ? { id, label } : option)),
                  `choice ${id}`,
                )
              }
            />
            <IconButton
              icon={X}
              label={t("removeChoice", { name: label })}
              onClick={() => onChange(without(options, id))}
            />
          </li>
        ))}
      </ul>
      <form className={styles.addChoice} onSubmit={add} noValidate>
        <TextField
          label={t("another")}
          value={name}
          maxLength={120}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />
        <Button submit icon={Plus}>
          {t("add")}
        </Button>
      </form>
    </>
  );
}
