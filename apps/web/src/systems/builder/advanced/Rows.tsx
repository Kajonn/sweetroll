import { Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "../../../design/Button.tsx";
import { CheckField, SelectField, TextField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { List, Row } from "../../../design/List.tsx";
import { Dialog } from "../../../design/Overlay.tsx";
import { SortableList } from "../../../design/Sortable.tsx";
import { Empty } from "../../../design/Surface.tsx";
import { formatNumber, texts } from "../../../i18n/texts.ts";
import { moved } from "../../document/edit.ts";
import {
  addRow,
  type Column,
  removeRow,
  setValue,
  type Value,
  withRow,
  withTable,
} from "../../document/tables.ts";
import type { Dataset } from "../../document/types.ts";
import { PartOf } from "../actions/PartOf.tsx";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { AmountField, NameField } from "../inputs.tsx";
import { NewForm } from "../NewForm.tsx";
import { opener } from "../opener.tsx";

const t = texts("tableRows", {
  title: { one: "{count} row", other: "{count} rows" },
  add: "Row",
  new: "New row",
  find: "Find",
  nothing: "No row has this name",
  value: "{column} {value}",
  yes: "yes",
  no: "no",
  usual: "Nothing chosen",
  more: "Show more",
  remove: "Remove the row",
});

type Record = Dataset["records"][number];
const MOST = 1000;
/** From here on it is quicker to type a few letters than to look through the list. */
const MANY = 8;
const PAGE = 50;
const FEW = 4;

/** The rows of a table. The one that is edited opens in its place. */
export function Rows({ table, columns }: { table: Dataset; columns: readonly Column[] }) {
  const { edit } = useBuilder();
  const [open, setOpen] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [shown, setShown] = useState(PAGE);
  const { id: tableId, records } = table;
  const wanted = text.trim().toLocaleLowerCase();
  const found = records.filter(({ label }) => label.toLocaleLowerCase().includes(wanted));
  const some = found.slice(0, shown);
  const row = (record: Record, handle?: ReactNode) => {
    const isOpen = open === record.id;
    return (
      <Row
        key={record.id}
        title={record.label}
        detail={detailOf(record, columns)}
        handle={handle}
        open={opener({ open: isOpen, onToggle: () => setOpen(isOpen ? undefined : record.id) })}
      >
        {isOpen && <RowEditor tableId={tableId} record={record} columns={columns} />}
      </Row>
    );
  };
  const title = t("title", { count: records.length });
  return (
    <PartOf title={title} add={t("add")} onAdd={records.length < MOST && (() => setAdding(true))}>
      {records.length > MANY && (
        <TextField
          label={t("find")}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      {records.length > 0 && found.length === 0 && <Empty title={t("nothing")} />}
      {some.length > 0 &&
        (wanted === "" ? (
          <SortableList
            label={title}
            items={some}
            name={({ label }) => label}
            onMove={(from, to) =>
              edit((document) =>
                withTable(document, tableId, (table) => ({
                  ...table,
                  records: moved(table.records, from, to),
                })),
              )
            }
          >
            {row}
          </SortableList>
        ) : (
          <List label={title}>{some.map((record) => row(record))}</List>
        ))}
      {found.length > shown && (
        <Group>
          <Button onClick={() => setShown(shown + PAGE)}>{t("more")}</Button>
        </Group>
      )}
      <Dialog title={t("new")} open={adding} onClose={() => setAdding(false)}>
        <NewForm
          onDone={(name) => {
            let made = "";
            edit((document) => {
              const { document: next, rowId } = addRow(document, tableId, name);
              made = rowId;
              return next;
            });
            setText("");
            setShown(Math.max(shown, records.length + 1));
            setAdding(false);
            if (columns.length > 0) setOpen(made);
          }}
        />
      </Dialog>
    </PartOf>
  );
}

const valueIn = ({ values }: Record, { id, start }: Column): Value => values[id] ?? start;

function detailOf(record: Record, columns: readonly Column[]): string {
  return columns
    .slice(0, FEW)
    .flatMap((column) => {
      const value = valueIn(record, column);
      if (value === null || value === "") return [];
      const said =
        typeof value === "boolean"
          ? t(value ? "yes" : "no")
          : typeof value === "number"
            ? formatNumber(value)
            : (column.options?.find(({ id }) => id === value)?.label ?? value);
      return [t("value", { column: column.label, value: said })];
    })
    .join(", ");
}

function RowEditor({
  tableId,
  record,
  columns,
}: {
  tableId: string;
  record: Record;
  columns: readonly Column[];
}) {
  const { edit } = useBuilder();
  const { id } = record;
  const set = (columnId: string, value: Value) =>
    edit((document) => setValue(document, tableId, id, columnId, value), `${tableId} ${id} ${columnId}`);
  return (
    <div className={styles.editor}>
      <NameField
        value={record.label}
        onChange={(label) =>
          edit((document) => withRow(document, tableId, id, (row) => ({ ...row, label })), `${tableId} ${id}`)
        }
      />
      {columns.map((column) => (
        <ValueField
          key={column.id}
          column={column}
          value={valueIn(record, column)}
          onChange={(value) => set(column.id, value)}
        />
      ))}
      <Group>
        <Button icon={Trash2} onClick={() => edit((document) => removeRow(document, tableId, id))}>
          {t("remove")}
        </Button>
      </Group>
    </div>
  );
}

function ValueField({
  column: { label, type, options },
  value,
  onChange,
}: {
  column: Column;
  value: Value;
  onChange: (value: Value) => void;
}) {
  if (options)
    return (
      <SelectField
        label={label}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)}
      >
        <option value="">{t("usual")}</option>
        {options.map(({ id, label }) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </SelectField>
    );
  if (type === "boolean")
    return (
      <CheckField
        label={label}
        checked={value === true}
        onChange={(event) => onChange(event.target.checked)}
      />
    );
  if (type === "number")
    return <AmountField label={label} value={typeof value === "number" ? value : 0} onChange={onChange} />;
  return (
    <TextField
      label={label}
      value={value === null ? "" : String(value)}
      maxLength={2000}
      autoComplete="off"
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
