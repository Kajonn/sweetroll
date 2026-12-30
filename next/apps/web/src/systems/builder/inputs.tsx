import { type ComponentProps, type ReactNode, useRef, useState } from "react";
import { readNumber } from "../../design/numbers.ts";
import { NumberField, SelectField, TextField } from "../../design/Field.tsx";
import { texts } from "../../i18n/texts.ts";
import { withSource } from "../document/edit.ts";
import { ID_PATTERN } from "../document/ids.ts";
import type { Use } from "../document/uses.ts";
import { comparisonsFor, inWords, type WordGroup, wordsFor } from "../document/words.ts";
import { useBuilder } from "./BuilderContext.ts";
import styles from "./builder.module.css";

const t = texts("builderInputs", {
  name: "Name",
  needed: "Give it a name.",
  whole: "Type a whole number.",
  number: "Type a number.",
  least: "At least {min}.",
  most: "At most {max}.",
  identifier: "Name in formulas",
  identifierHint: "Formulas follow when you change it.",
  wrongId: "Small letters, digits and _, starting with a letter.",
  takenId: "Something else has this name.",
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
  lookup: "{column} from {table}",
  min: "The lowest of two",
  max: "The highest of two",
  floor: "Round down",
  ceil: "Round up",
  round: "Round",
  if: "One or the other",
});

const LONGEST_NAME = 120;

type Typed = {
  /** What is typed, as long as it is not a value yet. */
  readonly draft: string | undefined;
  readonly error?: string | undefined;
};

/** What something is called. The draft keeps the last name while none is typed. */
export function NameField({
  label = t("name"),
  value,
  onChange,
  ...rest
}: { label?: string; value: string; onChange: (value: string) => void } & Omit<
  ComponentProps<typeof TextField>,
  "label" | "value" | "onChange" | "error"
>) {
  const [empty, setEmpty] = useState(false);
  const before = useRef(value);
  return (
    <TextField
      maxLength={LONGEST_NAME}
      autoComplete="off"
      {...rest}
      label={label}
      value={empty ? "" : value}
      error={empty ? t("needed") : undefined}
      onChange={(event) => {
        const next = event.target.value;
        setEmpty(next.trim() === "");
        if (next.trim() !== "") onChange(next);
      }}
      onFocus={() => {
        before.current = value;
      }}
      onBlur={() => {
        if (empty) onChange(before.current);
        setEmpty(false);
      }}
    />
  );
}

/**
 * A number of the draft. The draft keeps the last one while something else is
 * typed. A `limit` counts once it is complete, since other numbers follow it.
 */
export function AmountField({
  value,
  onChange,
  whole = false,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
  limit = false,
  ...rest
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  whole?: boolean | undefined;
  min?: number | undefined;
  max?: number | undefined;
  limit?: boolean;
  hint?: ReactNode;
}) {
  const [{ draft, error }, setTyped] = useState<Typed>({ draft: undefined });
  const read = (text: string): number | string => {
    const number = readNumber(text);
    if (number === null || (whole && !Number.isInteger(number))) return t(whole ? "whole" : "number");
    if (number < min) return t("least", { min });
    return number > max ? t("most", { max }) : number;
  };
  // "1," and "1.0" are on the way to a number; the draft has it already.
  const shown =
    draft !== undefined && (limit || error !== undefined || read(draft) === value) ? draft : String(value);
  const settle = () => {
    const number = draft === undefined ? value : read(draft);
    setTyped({ draft: undefined });
    if (typeof number === "number" && number !== value) onChange(number);
  };
  return (
    <NumberField
      {...rest}
      negative={min < 0}
      value={shown}
      error={error}
      onChange={(event) => {
        const text = event.target.value;
        const number = read(text);
        setTyped({ draft: text, error: typeof number === "string" ? number : undefined });
        if (!limit && typeof number === "number" && number !== value) onChange(number);
      }}
      onBlur={settle}
      onKeyDown={(event) => event.key === "Enter" && settle()}
    />
  );
}

const GROUPS: readonly WordGroup[] = ["item", "attributes", "choices", "target", "roll", "slots"];
/** `|` is where one goes on typing. */
const CALCULATIONS = ["min", "max", "floor", "ceil", "round", "if"] as const;
const written = (name: (typeof CALCULATIONS)[number]): string =>
  ({ min: "min(|, )", max: "max(|, )", if: "if(|, , )" })[name as string] ?? `${name}(|)`;

/** What formulas call something. It is seldom changed, and everything that knows it follows. */
export function IdentifierField({
  value,
  taken,
  onChange,
}: {
  value: string;
  taken: ReadonlySet<string>;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState<string>();
  const wrong =
    draft === undefined || draft === value
      ? undefined
      : !ID_PATTERN.test(draft)
        ? t("wrongId")
        : taken.has(draft)
          ? t("takenId")
          : undefined;
  const done = () => {
    if (draft !== undefined && draft !== value && wrong === undefined) onChange(draft);
    setDraft(undefined);
  };
  return (
    <TextField
      label={t("identifier")}
      hint={t("identifierHint")}
      value={draft ?? value}
      error={wrong}
      maxLength={64}
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={done}
      onKeyDown={(event) => event.key === "Enter" && done()}
    />
  );
}

/** A formula as it is written, with what it says and what it can read. */
export function FormulaField({
  label = t("formula"),
  expressionId,
  use,
}: {
  label?: string;
  expressionId: string;
  /** What the formula is for, which decides what it can read. */
  use: Use;
}) {
  const { document, edit, findings } = useBuilder();
  const field = useRef<HTMLDivElement>(null);
  const caret = useRef<number>(undefined);
  const source = document.expressions.find(({ id }) => id === expressionId)?.source ?? "";
  const problem = findings.find((finding) => finding.expressionId === expressionId)?.message;
  const change = (next: string) =>
    edit((document) => withSource(document, expressionId, next), `source ${expressionId}`);
  const words = [...wordsFor(document, use), ...comparisonsFor(document, use)];

  const add = (text: string) => {
    const place = caret.current ?? source.length;
    const input = field.current?.querySelector("input");
    const [before = "", after = ""] = text.split("|");
    const gap = place > 0 && !/[\s(,]$/.test(source.slice(0, place)) ? " " : "";
    change(source.slice(0, place) + gap + before + after + source.slice(place));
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
        label={label}
        value={source}
        maxLength={1024}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        error={problem}
        hint={t("says", { words: inWords(document, use, source) })}
        onChange={(event) => change(event.target.value)}
        onSelect={(event) => {
          caret.current = event.currentTarget.selectionStart ?? undefined;
        }}
      />
      <SelectField label={t("add")} value="" onChange={(event) => add(event.target.value)}>
        <option value="" disabled>
          {t("choose")}
        </option>
        {GROUPS.map((group) => {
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
        })}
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
      </SelectField>
    </div>
  );
}
