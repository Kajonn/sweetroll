import { useState } from "react";
import { SelectField, TextField } from "../../design/Field.tsx";
import { Empty, Section } from "../../design/Surface.tsx";
import { isEmpty, valueText } from "../../fields/values.ts";
import { texts } from "../../i18n/texts.ts";
import { Problem } from "../../shell/Problem.tsx";
import { Loading } from "../../shell/Screen.tsx";
import styles from "./manage.module.css";
import { readable } from "../../composition/readable.ts";
import { type Table, useTable, useTables } from "./tables.ts";

const t = texts("rulesTexts", {
  title: "Rules texts",
  table: "Table",
  find: "Find in the table",
  none: "These rules have no texts",
  nothing: "Nothing in the table has these words",
  more: { one: "{count} more. Search to find it.", other: "{count} more. Search to find them." },
});

const SHOWN = 50;
type TableRecord = Table["records"][number];

/** What the rules say, to look something up at the table. */
export function RulesTexts() {
  const { data: tables, error, refetch } = useTables();
  const [chosen, setChosen] = useState<string>();
  const [text, setText] = useState("");
  const tableId = chosen ?? tables?.[0]?.datasetId;
  const table = useTable(tableId);
  const problem = error ?? table.error;
  const found = search(table.data?.records ?? [], text);
  return (
    <Section title={t("title")}>
      {problem && <Problem error={problem} onRetry={() => void (error ? refetch() : table.refetch())} />}
      {tables?.length === 0 && <Empty title={t("none")} />}
      {tables !== undefined && tables.length > 1 && (
        <SelectField label={t("table")} value={tableId} onChange={(event) => setChosen(event.target.value)}>
          {tables.map(({ datasetId, label }) => (
            <option key={datasetId} value={datasetId}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      {tableId !== undefined && (
        <TextField
          label={t("find")}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      {table.data === undefined && !problem && tables?.length !== 0 && <Loading />}
      {table.data && found.length === 0 && <Empty title={t("nothing")} />}
      <div>
        {found.slice(0, SHOWN).map((record) => (
          <RecordText key={record.id} record={record} />
        ))}
      </div>
      {found.length > SHOWN && <p className={styles.quiet}>{t("more", { count: found.length - SHOWN })}</p>}
    </Section>
  );
}

function RecordText({ record: { label, values } }: { record: TableRecord }) {
  const shown = Object.entries(values).filter(([, value]) => !isEmpty(value));
  return (
    <details className={styles.record}>
      <summary>{label}</summary>
      <dl>
        {shown.map(([id, value]) => (
          <div key={id}>
            <dt>{readable(id)}</dt>
            <dd>{valueText({}, value)}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

/** The records with all the words, those that have them in their name first. */
export function search(records: readonly TableRecord[], text: string): readonly TableRecord[] {
  const words = text.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return records;
  const has = (where: string) => {
    const lower = where.toLocaleLowerCase();
    return words.every((word) => lower.includes(word));
  };
  const named = records.filter(({ label }) => has(label));
  const others = records.filter(
    ({ label, values }) => !has(label) && has([label, ...Object.values(values)].join(" ")),
  );
  return [...named, ...others];
}
