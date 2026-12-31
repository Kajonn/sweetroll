import { type ComponentProps, type ReactNode, useRef } from "react";
import { SelectField, TextField } from "../../design/Field.tsx";
import { texts } from "../../i18n/texts.ts";
import { withSource } from "../document/edit.ts";
import type { Amount } from "../document/roll-terms.ts";
import type { SystemDocument } from "../document/types.ts";
import type { Use } from "../document/uses.ts";
import { comparisonsFor, inWords, type Word, type WordGroup, wordsFor } from "../document/words.ts";
import { useBuilder } from "./BuilderContext.ts";
import styles from "./builder.module.css";
import { AmountField } from "./inputs.tsx";

// Formulas and what stands in them: attributes, choices, the roll and tables.

const t = texts("formulaInputs", {
  formula: "Formula",
  says: "Says: {words}",
  add: "Add to the formula",
  choose: "Choose",
  attributes: "Attributes",
  item: "The item",
  choices: "Choices before the roll",
  target: "The other character",
  roll: "The roll",
  slots: "What they carry",
  tables: "Tables",
  calculations: "Calculations",
  aNumber: "A number",
  lookup: "{column} from {table}",
  min: "The lowest of two",
  max: "The highest of two",
  floor: "Round down",
  ceil: "Round up",
  round: "Round",
  if: "One or the other",
});

const GROUPS: readonly WordGroup[] = ["item", "attributes", "choices", "target", "roll", "slots"];
/** `|` is where one goes on typing. */
const CALCULATIONS = ["min", "max", "floor", "ceil", "round", "if"] as const;
const written = (name: (typeof CALCULATIONS)[number]): string =>
  ({ min: "min(|, )", max: "max(|, )", if: "if(|, , )" })[name as string] ?? `${name}(|)`;

/** What a formula can read, to choose from in a `SelectField`. */
export function WordOptions({ words }: { words: readonly Pick<Word, "group" | "source" | "label">[] }) {
  return GROUPS.map((group) => {
    const inside = words.filter((word) => word.group === group);
    return (
      inside.length > 0 && (
        <optgroup key={group} label={t(group)}>
          {inside.map(({ source, label }) => (
            <option key={source} value={source}>
              {label}
            </option>
          ))}
        </optgroup>
      )
    );
  });
}

/**
 * A number, or something that gives one: an attribute, or what the author wrote
 * in a formula. `label` names what is chosen, and `amount` the number.
 */
export function AmountOrWord({
  label,
  amount,
  value,
  use,
  first = 1,
  onChange,
  ...limits
}: {
  label: string;
  amount: string;
  value: Amount;
  use: Use;
  /** The number that it starts with when an attribute is replaced by one. */
  first?: number;
  onChange: (value: Amount) => void;
  min?: number;
  max?: number;
  whole?: boolean;
}) {
  const { document } = useBuilder();
  const words = wordsFor(document, use).filter(
    ({ type, source }) => type === "number" && source !== "roll.total",
  );
  const known = typeof value === "number" || words.some(({ source }) => source === value);
  if (words.length === 0 && typeof value === "number")
    return <AmountField label={amount} value={value} onChange={onChange} {...limits} />;
  return (
    <>
      <SelectField
        label={label}
        value={typeof value === "number" ? "" : value}
        onChange={(event) => onChange(event.target.value === "" ? first : event.target.value)}
      >
        <option value="">{t("aNumber")}</option>
        {!known && <option value={value}>{inWords(document, use, String(value))}</option>}
        <WordOptions words={words} />
      </SelectField>
      {typeof value === "number" && (
        <AmountField label={amount} value={value} onChange={onChange} {...limits} />
      )}
    </>
  );
}

/** A text that is made of what stands in a list below it, each put in where the caret is. */
export function ComposedField({
  add,
  value,
  onChange,
  children,
  ...rest
}: {
  label: string;
  /** The name of the list. In what it gives, `|` is where one goes on typing. */
  add: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
} & Pick<
  ComponentProps<typeof TextField>,
  "hint" | "error" | "maxLength" | "spellCheck" | "autoCapitalize"
>) {
  const field = useRef<HTMLDivElement>(null);
  const caret = useRef<number>(undefined);
  const put = (text: string) => {
    const place = Math.min(caret.current ?? value.length, value.length);
    const input = field.current?.querySelector("input");
    const [before = "", after = ""] = text.split("|");
    const gap = place > 0 && !/[\s(,]$/.test(value.slice(0, place)) ? " " : "";
    onChange(value.slice(0, place) + gap + before + after + value.slice(place));
    const next = place + gap.length + before.length;
    caret.current = next;
    // After the new text is in the field.
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(next, next);
    });
  };
  return (
    <div ref={field} className={styles.formula}>
      <TextField
        autoComplete="off"
        {...rest}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onSelect={(event) => {
          caret.current = event.currentTarget.selectionStart ?? undefined;
        }}
      />
      <SelectField label={add} value="" onChange={(event) => put(event.target.value)}>
        <option value="" disabled>
          {t("choose")}
        </option>
        {children}
      </SelectField>
    </div>
  );
}

/** A formula as it is written, with what it says and what it can read. */
export function FormulaField({
  label = t("formula"),
  expressionId,
  use,
  write = (document, source) => withSource(document, expressionId, source),
}: {
  label?: string;
  expressionId: string;
  /** Puts the formula into the draft, together with what has to follow it. */
  write?: (document: SystemDocument, source: string) => SystemDocument;
  /** What the formula is for, which decides what it can read. */
  use: Use;
}) {
  const { document, edit, findings } = useBuilder();
  const source = document.expressions.find(({ id }) => id === expressionId)?.source ?? "";
  const problem = findings.find((finding) => finding.expressionId === expressionId)?.message;
  const words = [...wordsFor(document, use), ...comparisonsFor(document, use)];
  return (
    <ComposedField
      label={label}
      add={t("add")}
      value={source}
      maxLength={1024}
      autoCapitalize="none"
      spellCheck={false}
      error={problem}
      hint={t("says", { words: inWords(document, use, source) })}
      onChange={(next) => edit((document) => write(document, next), `source ${expressionId}`)}
    >
      <WordOptions words={words} />
      {document.referenceData.some(({ columns }) => columns) && (
        <optgroup label={t("tables")}>
          {document.referenceData.flatMap(({ id, label: table, columns = {} }) =>
            Object.keys(columns).map((column) => (
              <option key={`${id} ${column}`} value={`lookup("${id}", |, "${column}")`}>
                {t("lookup", { table, column })}
              </option>
            )),
          )}
        </optgroup>
      )}
      <optgroup label={t("calculations")}>
        {CALCULATIONS.map((name) => (
          <option key={name} value={written(name)}>
            {t(name)}
          </option>
        ))}
      </optgroup>
    </ComposedField>
  );
}
