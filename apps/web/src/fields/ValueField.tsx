import { CheckField, Choices, LongTextField, NumberField, SelectField, TextField } from "../design/Field.tsx";
import { texts } from "../i18n/texts.ts";
import type { Draft, Shape } from "./values.ts";

const t = texts("valueField", { choose: "Nothing chosen", range: "{min} to {max}" });

/** Longer texts get more than one line to be written in. */
const ONE_LINE = 120;
/** Beyond this a limit is there for the computer and not for the person. */
const WORTH_SAYING = 1_000_000;

/** The control for one value of a character, an item or a form. */
export function ValueField({
  shape,
  draft,
  onChange,
  error,
  first = false,
}: {
  shape: Shape;
  draft: Draft;
  onChange: (draft: Draft) => void;
  error?: string | undefined;
  /** Has the focus when its dialog opens. */
  first?: boolean;
}) {
  const { label, kind, required = false, min, max, options = [], maxLength } = shape;
  const focus = first ? { "data-first": true } : {};
  if (kind === "boolean")
    return (
      <CheckField
        label={label}
        checked={draft === true}
        onChange={(event) => onChange(event.target.checked)}
        {...focus}
      />
    );
  if (kind === "multiChoice") {
    const chosen = Array.isArray(draft) ? (draft as readonly string[]) : [];
    return (
      <Choices label={label} error={error}>
        {options.map(({ id, label }) => (
          <CheckField
            key={id}
            label={label}
            checked={chosen.includes(id)}
            onChange={(event) =>
              onChange(event.target.checked ? [...chosen, id] : chosen.filter((other) => other !== id))
            }
          />
        ))}
      </Choices>
    );
  }
  const common = {
    label,
    error,
    value: String(draft),
    ...focus,
  };
  if (kind === "singleChoice")
    return (
      <SelectField {...common} onChange={(event) => onChange(event.target.value)}>
        {(!required || draft === "") && <option value="">{t("choose")}</option>}
        {options.map(({ id, label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </SelectField>
    );
  if (kind === "integer" || kind === "decimal") {
    const said = [min, max].every((limit) => limit !== undefined && Math.abs(limit) < WORTH_SAYING);
    return (
      <NumberField
        {...common}
        negative={min === undefined || min < 0}
        hint={said ? t("range", { min: min ?? 0, max: max ?? 0 }) : undefined}
        onChange={(event) => onChange(event.target.value)}
        onFocus={(event) => event.target.select()}
      />
    );
  }
  const Field = maxLength !== undefined && maxLength <= ONE_LINE ? TextField : LongTextField;
  return <Field {...common} maxLength={maxLength} onChange={(event) => onChange(event.target.value)} />;
}
