import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../../../design/Button.tsx";
import { SelectField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { List, Row } from "../../../design/List.tsx";
import { Dialog } from "../../../design/Overlay.tsx";
import { texts } from "../../../i18n/texts.ts";
import {
  addAttribute,
  addColumn,
  attributesOf,
  changeColumnType,
  type Column,
  removeColumn,
  renameColumn,
} from "../../document/tables.ts";
import type { Dataset, ValueType } from "../../document/types.ts";
import { PartOf } from "../actions/PartOf.tsx";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { IdentifierField } from "../inputs.tsx";
import { NewForm } from "../NewForm.tsx";
import { opener } from "../opener.tsx";

const t = texts("tableColumns", {
  title: "Columns",
  hint: "What a row has besides its name, such as a price or a weight.",
  add: "Column",
  new: "New column",
  kind: "What stands in it",
  number: "Numbers",
  text: "Texts",
  boolean: "Yes or no",
  choice: "A choice",
  key: "{kind}, rows are found by it",
  attributes: "Attributes that differ",
  attributesHint: "Everything else is as for any new character.",
  addAttribute: "Add an attribute",
  choose: "Choose",
  remove: "Remove the column",
});

const TYPES: readonly ValueType[] = ["number", "text", "boolean"];
const MOST = 64;

/** What the rows of a table have: columns, or attributes for ready-made characters. */
export function Columns({ table: { id: tableId }, columns }: { table: Dataset; columns: readonly Column[] }) {
  const { document, edit } = useBuilder();
  const [open, setOpen] = useState<string>();
  const [adding, setAdding] = useState(false);
  const attributes = attributesOf(document, tableId);
  const isReady = attributes.length > 0;
  const free = attributes.filter(({ id }) => !columns.some((column) => column.id === id));
  const removeButton = (id: string) => (
    <Group>
      <Button icon={Trash2} onClick={() => edit((document) => removeColumn(document, tableId, id))}>
        {t("remove")}
      </Button>
    </Group>
  );
  return (
    <PartOf
      title={t(isReady ? "attributes" : "title")}
      hint={t(isReady ? "attributesHint" : "hint")}
      add={t("add")}
      onAdd={!isReady && columns.length < MOST && (() => setAdding(true))}
    >
      {columns.length > 0 && (
        <List label={t(isReady ? "attributes" : "title")}>
          {columns.map(({ id, label, type, options, isKey }) => {
            const isOpen = open === id;
            const kind = t(options ? "choice" : type);
            return (
              <Row
                key={id}
                title={label}
                detail={isKey ? t("key", { kind }) : kind}
                open={opener({ open: isOpen, onToggle: () => setOpen(isOpen ? undefined : id) })}
              >
                {isOpen && (
                  <div className={styles.editor}>
                    {!attributes.some((one) => one.id === id) && (
                      <>
                        <IdentifierField
                          value={id}
                          taken={new Set(columns.map((column) => column.id))}
                          onChange={(to) => {
                            edit((document) => renameColumn(document, tableId, { from: id, to }));
                            setOpen(to);
                          }}
                        />
                        <KindField
                          value={type}
                          onChange={(type) =>
                            edit((document) => changeColumnType(document, tableId, id, type))
                          }
                        />
                      </>
                    )}
                    {removeButton(id)}
                  </div>
                )}
              </Row>
            );
          })}
        </List>
      )}
      {free.length > 0 && (
        <SelectField
          label={t("addAttribute")}
          value=""
          onChange={(event) => {
            const column = free.find(({ id }) => id === event.target.value);
            if (column) edit((document) => addAttribute(document, tableId, column));
          }}
        >
          <option value="" disabled>
            {t("choose")}
          </option>
          {free.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      <Dialog title={t("new")} open={adding} onClose={() => setAdding(false)}>
        <NewColumn
          onDone={(name, type) => {
            edit((document) => addColumn(document, tableId, { name, type }).document);
            setAdding(false);
          }}
        />
      </Dialog>
    </PartOf>
  );
}

function NewColumn({ onDone }: { onDone: (name: string, type: ValueType) => void }) {
  const [type, setType] = useState<ValueType>("number");
  return (
    <NewForm longest={64} onDone={(name) => onDone(name, type)}>
      <KindField value={type} onChange={setType} />
    </NewForm>
  );
}

const KindField = ({ value, onChange }: { value: ValueType; onChange: (type: ValueType) => void }) => (
  <SelectField
    label={t("kind")}
    value={value}
    onChange={(event) => onChange(event.target.value as ValueType)}
  >
    {TYPES.map((type) => (
      <option key={type} value={type}>
        {t(type)}
      </option>
    ))}
  </SelectField>
);
