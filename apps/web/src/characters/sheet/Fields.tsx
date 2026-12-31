import { Pencil } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { Button, IconButton } from "../../design/Button.tsx";
import { CheckField } from "../../design/Field.tsx";
import { Stat, Stats } from "../../design/List.tsx";
import { Dialog } from "../../design/Overlay.tsx";
import { ValueField } from "../../fields/ValueField.tsx";
import { type Draft, draftOf, isEmpty, readDraft, shapeOf, valueText } from "../../fields/values.ts";
import { texts } from "../../i18n/texts.ts";
import type { FieldElement } from "../../sync/subject.ts";
import { useSheet } from "./SheetContext.ts";
import styles from "./sheet.module.css";
import { Validations } from "./Validations.tsx";

const t = texts("sheetFields", {
  change: "Change",
  changeOf: "Change {name}",
  save: "Save",
  empty: "Nothing here yet.",
});

/** Short values next to each other. One that can be changed opens a dialog. */
export function Tiles({ label, fields }: { label: string; fields: readonly FieldElement[] }) {
  const { editable } = useSheet();
  const [editing, setEditing] = useState<string>();
  return (
    <>
      <Stats label={label}>
        {fields.map((field) => (
          <Stat
            key={field.id}
            label={field.label}
            value={valueText(field.constraints, field.value)}
            {...(editable && field.editable
              ? { onEdit: () => setEditing(field.id), editLabel: t("change") }
              : {})}
          />
        ))}
      </Stats>
      <Validations of={fields.flatMap(({ validations }) => validations)} />
      <EditField field={fields.find(({ id }) => id === editing)} onClose={() => setEditing(undefined)} />
    </>
  );
}

/** A switch, a choice of several or a longer text, each on lines of its own. */
export function FieldBlock({ field }: { field: FieldElement }) {
  const { editable, run } = useSheet();
  const { fieldId, fieldKind, label, value, validations } = field;
  if (fieldKind === "boolean")
    return (
      <div>
        <CheckField
          label={label}
          checked={value === true}
          disabled={!editable || !field.editable}
          onChange={(event) => run({ kind: "setField", fieldId, value: event.target.checked })}
        />
        <Validations of={validations} />
      </div>
    );
  return (
    <div className={styles.field}>
      <h3>{label}</h3>
      <EditButton field={field} />
      <FieldText field={field} />
      <Validations of={validations} />
    </div>
  );
}

export function FieldText({ field: { constraints, value } }: { field: FieldElement }) {
  if (isEmpty(value)) return <p className={styles.nothing}>{t("empty")}</p>;
  return <p className={styles.text}>{valueText(constraints, value)}</p>;
}

export function EditButton({ field }: { field: FieldElement }) {
  const { editable } = useSheet();
  const [open, setOpen] = useState(false);
  if (!editable || !field.editable) return null;
  return (
    <>
      <IconButton icon={Pencil} label={t("changeOf", { name: field.label })} onClick={() => setOpen(true)} />
      <EditField field={open ? field : undefined} onClose={() => setOpen(false)} />
    </>
  );
}

function EditField({ field, onClose }: { field: FieldElement | undefined; onClose: () => void }) {
  const form = useId();
  return (
    <Dialog
      title={field?.label ?? ""}
      open={field !== undefined}
      onClose={onClose}
      actions={
        <Button look="primary" wide submit form={form}>
          {t("save")}
        </Button>
      }
    >
      {field && <EditForm id={form} field={field} onDone={onClose} />}
    </Dialog>
  );
}

function EditForm({ id, field, onDone }: { id: string; field: FieldElement; onDone: () => void }) {
  const { run } = useSheet();
  const shape = shapeOf(field);
  const [draft, setDraft] = useState<Draft>(() => draftOf(shape, field.value));
  const [error, setError] = useState<string>();
  const save = (event: FormEvent) => {
    event.preventDefault();
    const read = readDraft(shape, draft);
    if ("error" in read) return setError(read.error);
    if (JSON.stringify(read.value) !== JSON.stringify(field.value)) {
      run({ kind: "setField", fieldId: field.fieldId, value: read.value });
    }
    onDone();
  };
  return (
    <form id={id} onSubmit={save}>
      <ValueField
        shape={shape}
        draft={draft}
        error={error}
        first
        onChange={(draft) => {
          setDraft(draft);
          setError(undefined);
        }}
      />
    </form>
  );
}
