import { type FormEvent, useState } from "react";
import { readNumber } from "../../design/numbers.ts";
import { LongTextField, NumberField, TextField } from "../../design/Field.tsx";
import { draftOf } from "../../fields/values.ts";
import { texts } from "../../i18n/texts.ts";
import type { EntryField } from "./entries.ts";
import {
  type Answers,
  type Drafts,
  EntryFieldControl,
  fieldDraft,
  readFields,
  type Values,
} from "./EntryFields.tsx";

const t = texts("entryForm", {
  name: "Name",
  description: "Description",
  notes: "Notes",
  quantity: "Quantity",
  needName: "Give it a name.",
  needQuantity: "Type a whole number from 1.",
});

const NAME_LENGTH = 200;
const TEXT_LENGTH = 2000;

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

/** No field of a system has this ID. */
const QUANTITY = " quantity";
const OWN = ["name", "description", "notes"] as const;

function readOwn(drafts: Drafts): Answers {
  const name = String(drafts.name).trim();
  return {
    values: { ...drafts, name },
    errors: name === "" ? { name: t("needName") } : {},
  };
}
