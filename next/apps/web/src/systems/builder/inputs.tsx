import { type ComponentProps, type ReactNode, useRef, useState } from "react";
import { NumberField, TextField } from "../../design/Field.tsx";
import { readNumber } from "../../design/numbers.ts";
import { texts } from "../../i18n/texts.ts";
import { ID_PATTERN } from "../document/ids.ts";

// The fields of the builder that every part of it needs.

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

/** A text that counts once it is complete, because others follow it or because it is read as something else. */
export function SettledField({
  value,
  check = () => undefined,
  onChange,
  ...rest
}: {
  label: string;
  hint?: ReactNode;
  value: string;
  /** What is wrong with a text, if anything. */
  check?: (text: string) => string | undefined;
  onChange: (value: string) => void;
} & Pick<ComponentProps<typeof TextField>, "maxLength">) {
  const [draft, setDraft] = useState<string>();
  const wrong = draft === undefined || draft === value ? undefined : check(draft);
  const settle = () => {
    if (draft !== undefined && draft !== value && wrong === undefined) onChange(draft);
    setDraft(undefined);
  };
  return (
    <TextField
      {...rest}
      value={draft ?? value}
      error={wrong}
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={settle}
      onKeyDown={(event) => event.key === "Enter" && settle()}
    />
  );
}

/** What formulas call something. It is seldom changed, and everything that knows it follows. */
export const IdentifierField = ({
  taken,
  ...rest
}: {
  value: string;
  taken: ReadonlySet<string>;
  onChange: (value: string) => void;
}) => (
  <SettledField
    {...rest}
    label={t("identifier")}
    hint={t("identifierHint")}
    maxLength={64}
    check={(id) => (ID_PATTERN.test(id) ? (taken.has(id) ? t("takenId") : undefined) : t("wrongId"))}
  />
);
