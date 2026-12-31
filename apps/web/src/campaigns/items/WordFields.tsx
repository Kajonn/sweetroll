import { LongTextField, NumberField, SelectField, TextField } from "../../design/Field.tsx";
import { texts } from "../../i18n/texts.ts";
import { type ItemKind, type ItemText, NAME, QUANTITY, type Wrong } from "./filling.ts";
import { KINDS, kindName } from "./items.ts";

const t = texts("wordFields", {
  kind: "What it is",
  name: "Name",
  description: "Description",
  notes: "Notes",
  quantity: "How many at once",
  quantityHint: "Such as 20 for arrows. It can be changed on a sheet.",
});

type Props = { text: ItemText; onChange: (part: Partial<ItemText>) => void };

export const KindField = ({ text: { kind }, onChange }: Props) => (
  <SelectField
    label={t("kind")}
    value={kind}
    onChange={(event) => onChange({ kind: event.target.value as ItemKind, baseId: "", drafts: {} })}
  >
    {KINDS.map((kind) => (
      <option key={kind} value={kind}>
        {kindName(kind)}
      </option>
    ))}
  </SelectField>
);

/** The words of an item, which every one of them has. */
export function WordFields({ text, wrong, onChange }: Props & { wrong: Wrong }) {
  return (
    <>
      <TextField
        label={t("name")}
        value={text.name}
        maxLength={200}
        autoComplete="off"
        error={wrong[NAME]}
        onChange={(event) => onChange({ name: event.target.value })}
      />
      {(["description", "notes"] as const).map((part) => (
        <LongTextField
          key={part}
          label={t(part)}
          value={text[part]}
          maxLength={2000}
          onChange={(event) => onChange({ [part]: event.target.value })}
        />
      ))}
      {text.kind === "item" && (
        <NumberField
          label={t("quantity")}
          hint={t("quantityHint")}
          value={text.quantity}
          error={wrong[QUANTITY]}
          onChange={(event) => onChange({ quantity: event.target.value })}
        />
      )}
    </>
  );
}
