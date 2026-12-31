import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../design/Button.tsx";
import { CheckField, SelectField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { Dialog } from "../../../design/Overlay.tsx";
import { Notice } from "../../../design/Surface.tsx";
import { texts } from "../../../i18n/texts.ts";
import { removeDataset } from "../../document/remove.ts";
import { attributesOf, columnsOf, usersOfTable, withLookup, withTable } from "../../document/tables.ts";
import type { Dataset } from "../../document/types.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { NameField } from "../inputs.tsx";
import { at } from "../places.ts";
import { Columns } from "./Columns.tsx";
import { Rows } from "./Rows.tsx";

const t = texts("tableEditor", {
  usedBy: "Used by {names}.",
  unused: "Nothing uses it yet. An attribute can offer its rows, and a formula can look values up in it.",
  lookup: "Formulas can look up values",
  lookupHint: "Then every row has a value in every column.",
  key: "Rows are found by",
  keyHint: "Every row needs another value here.",
  delete: "Delete the table",
  deleteSure: "Delete {name}?",
  deleteText: "{names} will have to do without it. You can undo this.",
  keep: "Keep it",
});

/** One table: its rows, and what each of them has. */
export function TableEditor({ table, onGone }: { table: Dataset; onGone: () => void }) {
  const { document, edit, findings } = useBuilder();
  const [asked, setAsked] = useState(false);
  const { id, label } = table;
  const columns = columnsOf(document, id);
  const names = usersOfTable(document, id).join(", ");
  const isReady = attributesOf(document, id).length > 0;
  const remove = () => {
    edit((document) => removeDataset(document, id));
    onGone();
  };
  return (
    <div className={styles.editor}>
      {findings
        .filter(({ to, expressionId }) => to === at.table(id) && expressionId === undefined)
        .map(({ about, message }) => (
          <Notice key={`${about} ${message}`} tone="danger" title={about}>
            {message}
          </Notice>
        ))}
      <NameField
        value={label}
        onChange={(label) =>
          edit((document) => withTable(document, id, (table) => ({ ...table, label })), `${id} label`)
        }
      />
      <p className={styles.quiet}>{names === "" ? t("unused") : t("usedBy", { names })}</p>
      <Columns table={table} columns={columns} />
      {!isReady && (
        <CheckField
          label={t("lookup")}
          hint={t("lookupHint")}
          checked={table.columns !== undefined}
          onChange={() => edit((document) => withLookup(document, id, table.columns === undefined))}
        />
      )}
      {table.columns !== undefined && (
        <SelectField
          label={t("key")}
          hint={t("keyHint")}
          value={table.keyColumn ?? ""}
          onChange={(event) => {
            const keyColumn = event.target.value;
            edit((document) => withTable(document, id, (table) => ({ ...table, keyColumn })));
          }}
        >
          {columns.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      <Rows table={table} columns={columns} />
      <Group>
        <Button icon={Trash2} onClick={() => (names === "" ? remove() : setAsked(true))}>
          {t("delete")}
        </Button>
      </Group>
      <Dialog
        title={t("deleteSure", { name: label })}
        open={asked}
        onClose={() => setAsked(false)}
        actions={
          <>
            <Button onClick={() => setAsked(false)}>{t("keep")}</Button>
            <Button look="danger" onClick={remove}>
              {t("delete")}
            </Button>
          </>
        }
      >
        <p>{t("deleteText", { names })}</p>
      </Dialog>
    </div>
  );
}
