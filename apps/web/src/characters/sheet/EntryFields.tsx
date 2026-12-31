import type { ResourceValueV1 } from "@sweetroll/rules/schema";
import { Choices, NumberField } from "../../design/Field.tsx";
import { Group } from "../../design/Frame.tsx";
import { readNumber } from "../../design/numbers.ts";
import { ValueField } from "../../fields/ValueField.tsx";
import { type Draft, draftOf, readDraft, type Shape } from "../../fields/values.ts";
import { texts } from "../../i18n/texts.ts";
import type { EntryField } from "./entries.ts";

const t = texts("entryFields", {
  current: "Now",
  max: "Maximum",
  needAmounts: "Type two numbers, the first not above the second.",
});

export type Values = Readonly<Record<string, unknown>>;
/** What someone typed about an item: its values by the ID of their field. */
export type Drafts = Readonly<Record<string, Draft | { current: string; max: string }>>;
export type Answers = { readonly values: Values; readonly errors: Readonly<Record<string, string>> };

/** The control for one value that the rules give an item. */
export function EntryFieldControl({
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

const isAmounts = (draft: Drafts[string]): draft is { current: string; max: string } =>
  typeof draft === "object" && "current" in draft;

export function fieldDraft(field: EntryField, value: unknown): Drafts[string] {
  const { kind } = field;
  if (kind !== "resource") return draftOf({ kind }, value);
  const { current, max } = (value ?? { current: 0, max: 0 }) as ResourceValueV1;
  return { current: String(current), max: String(max) };
}

/** The values that were typed, or what is wrong with them. */
export function readFields(fields: readonly EntryField[], drafts: Drafts): Answers {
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
