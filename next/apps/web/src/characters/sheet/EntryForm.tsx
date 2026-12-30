import type { ResourceValueV1 } from "@sweetroll/rules/schema";
import { type FormEvent, useState } from "react";
import { readNumber } from "../../design/numbers.ts";
import { Choices, LongTextField, NumberField, TextField } from "../../design/Field.tsx";
import { Group } from "../../design/Frame.tsx";
import { ValueField } from "../../fields/ValueField.tsx";
import { type Draft, draftOf, readDraft, type Shape } from "../../fields/values.ts";
import { texts } from "../../i18n/texts.ts";
import type { EntryField } from "./entries.ts";

const t = texts("entryForm", {
  name: "Name",
  description: "Description",
  notes: "Notes",
  quantity: "Quantity",
  current: "Now",
  max: "Maximum",
  needName: "Give it a name.",
  needQuantity: "Type a whole number from 1.",
  needAmounts: "Type two numbers, the first not above the second.",
});

const NAME_LENGTH = 200;
const TEXT_LENGTH = 2000;

type Values = Readonly<Record<string, unknown>>;
/** What someone typed about an item: its values by the ID of their field. */
type Drafts = Readonly<Record<string, Draft | { current: string; max: string }>>;
export type Filled = { readonly values: Values; readonly quantity?: number };

type Given = {
  /** The fields that the rules give the item; without them it has a name and texts. */
  readonly fields: readonly EntryField[] | undefined;
  readonly values: Values;
  /** Absent for what there is always one of. */
  readonly quantity: number | undefined;
};

/** The values of an item, for a new one and for one that is changed. */
export function EntryForm({
  id,
  given,
  onFilled,
}: {
  id: string;
  given: Given;
  /** Told of the values that differ from the given ones. */
  onFilled: (filled: Filled) => void;
}) {
  const { fields, values, quantity } = given;
  const [drafts, setDrafts] = useState<Drafts>(() =>
    fields === undefined
      ? Object.fromEntries(OWN.map((name) => [name, draftOf({ kind: "text" }, values[name])]))
      : Object.fromEntries(fields.map((field) => [field.id, fieldDraft(field, values[field.id])])),
  );
  const [count, setCount] = useState(String(quantity ?? 1));
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const set = (name: string) => (draft: Drafts[string]) =>
    setDrafts((before) => ({ ...before, [name]: draft }));

  const save = (event: FormEvent) => {
    event.preventDefault();
    const read = fields === undefined ? readOwn(drafts) : readFields(fields, drafts);
    const amount = readNumber(count);
    const wrong = quantity !== undefined && (amount === null || !Number.isSafeInteger(amount) || amount < 1);
    const found = { ...read.errors, ...(wrong && { [QUANTITY]: t("needQuantity") }) };
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const changed = Object.entries(read.values).filter(
      ([name, value]) => JSON.stringify(value) !== JSON.stringify(values[name] ?? null),
    );
    onFilled({
      values: Object.fromEntries(changed),
      ...(quantity !== undefined && amount !== null && { quantity: amount }),
    });
  };

  return (
    <form id={id} onSubmit={save} noValidate>
      {fields === undefined ? (
        <>
          <TextField
            label={t("name")}
            value={String(drafts.name)}
            maxLength={NAME_LENGTH}
            error={errors.name}
            data-first
            onChange={(event) => set("name")(event.target.value)}
          />
          {(["description", "notes"] as const).map((name) => (
            <LongTextField
              key={name}
              label={t(name)}
              value={String(drafts[name])}
              maxLength={TEXT_LENGTH}
              onChange={(event) => set(name)(event.target.value)}
            />
          ))}
        </>
      ) : (
        fields.map((field) => (
          <EntryFieldControl
            key={field.id}
            field={field}
            draft={drafts[field.id] ?? ""}
            error={errors[field.id]}
            onChange={set(field.id)}
          />
        ))
      )}
      {quantity !== undefined && (
        <NumberField
          label={t("quantity")}
          value={count}
          error={errors[QUANTITY]}
          onChange={(event) => setCount(event.target.value)}
        />
      )}
    </form>
  );
}

function EntryFieldControl({
  field,
  draft,
  error,
  onChange,
}: {
  field: EntryField;
  draft: Drafts[string];
  error: string | undefined;
  onChange: (draft: Drafts[string]) => void;
}) {
  if (isAmounts(draft))
    return (
      <Choices label={field.label} error={error}>
        <Group>
          {(["current", "max"] as const).map((part) => (
            <NumberField
              key={part}
              label={t(part)}
              value={draft[part]}
              negative={(field.min ?? 0) < 0}
              onChange={(event) => onChange({ ...draft, [part]: event.target.value })}
            />
          ))}
        </Group>
      </Choices>
    );
  return <ValueField shape={field as Shape} draft={draft} error={error} onChange={onChange} />;
}

/** No field of a system has this ID. */
const QUANTITY = " quantity";
const OWN = ["name", "description", "notes"] as const;

const isAmounts = (draft: Drafts[string]): draft is { current: string; max: string } =>
  typeof draft === "object" && "current" in draft;

function fieldDraft(field: EntryField, value: unknown): Drafts[string] {
  const { kind } = field;
  if (kind !== "resource") return draftOf({ kind }, value);
  const { current, max } = (value ?? { current: 0, max: 0 }) as ResourceValueV1;
  return { current: String(current), max: String(max) };
}

type Answers = { readonly values: Values; readonly errors: Readonly<Record<string, string>> };

function readOwn(drafts: Drafts): Answers {
  const name = String(drafts.name).trim();
  return {
    values: { ...drafts, name },
    errors: name === "" ? { name: t("needName") } : {},
  };
}

function readFields(fields: readonly EntryField[], drafts: Drafts): Answers {
  const values: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const field of fields) {
    const draft = drafts[field.id] ?? "";
    if (isAmounts(draft)) {
      const [current, max] = [readNumber(draft.current), readNumber(draft.max)];
      if (current === null || max === null || current > max) errors[field.id] = t("needAmounts");
      else values[field.id] = { current, max };
    } else {
      const read = readDraft(field as Shape, draft);
      if ("error" in read) errors[field.id] = read.error;
      else values[field.id] = read.value;
    }
  }
  return { values, errors };
}
