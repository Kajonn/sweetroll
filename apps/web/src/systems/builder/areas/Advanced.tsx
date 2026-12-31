import { ArrowLeft, Plus } from "lucide-react";
import { useState } from "react";
import { useLocation, useParams, useSearchParams } from "wouter";
import { Button } from "../../../design/Button.tsx";
import { SelectField } from "../../../design/Field.tsx";
import { List, Row } from "../../../design/List.tsx";
import { More } from "../../../design/More.tsx";
import { Dialog } from "../../../design/Overlay.tsx";
import { Section } from "../../../design/Surface.tsx";
import { texts } from "../../../i18n/texts.ts";
import { IconLink, linkTo } from "../../../shell/links.tsx";
import { addCheck } from "../../document/checks.ts";
import { addTable, type TableUse } from "../../document/tables.ts";
import type { Validation } from "../../document/types.ts";
import { inWords } from "../../document/words.ts";
import { AllFormulas } from "../advanced/AllFormulas.tsx";
import { CheckEditor } from "../advanced/CheckEditor.tsx";
import { TableEditor } from "../advanced/TableEditor.tsx";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { Mark } from "../marks.tsx";
import { NewForm } from "../NewForm.tsx";
import { opener } from "../opener.tsx";
import { at } from "../places.ts";

const t = texts("advancedArea", {
  checks: "Checks",
  checksText: "A check tells players when something about their character is not right.",
  check: "Check",
  newCheck: "New check",
  silent: "Says nothing",
  right: "All is well when {words}",
  says: "What players read",
  needed: "Say what players read.",
  who: "Characters",
  tables: "Tables",
  tablesText: "Rows to choose from, values that formulas look up, or characters that are ready to play.",
  table: "Table",
  newTable: "New table",
  rows: { one: "{count} row", other: "{count} rows" },
  use: "What it is for",
  list: "Something to choose from",
  lookup: "Values that formulas look up",
  ready: "Ready-made characters",
  readyOf: "Ready-made characters: {name}",
  firstRow: "First",
  formulas: "Formulas",
  formulasText: "Every formula is changed where it is used. Here they stand together.",
  all: { one: "{count} formula", other: "All {count} formulas" },
  back: "Back to Advanced",
});

const MOST = { checks: 256, tables: 64 } as const;

export default function Advanced() {
  const { document, home } = useBuilder();
  const { item } = useParams<{ item?: string }>();
  const [, go] = useLocation();
  const list = `${home}/advanced`;
  const table = document.referenceData.find(({ id }) => id === item);
  if (table)
    return (
      <Section title={table.label} before={<IconLink to={list} icon={ArrowLeft} label={t("back")} />}>
        <TableEditor key={table.id} table={table} onGone={() => go(list, { replace: true })} />
      </Section>
    );
  const { length: count } = document.expressions;
  return (
    <>
      <Checks />
      <Tables />
      {count > 0 && (
        <Section title={t("formulas")}>
          <p className={styles.quiet}>{t("formulasText")}</p>
          <More label={t("all", { count })}>
            <AllFormulas />
          </More>
        </Section>
      )}
    </>
  );
}

function Checks() {
  const { document, edit, findings } = useBuilder();
  const { validations, entities } = document;
  const [search, setSearch] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const open = search.get("at");
  const show = (id: string | undefined) => setSearch(id === undefined ? {} : { at: id }, { replace: true });
  const detailOf = ({ id, expressionId }: Validation) => {
    const source = document.expressions.find((one) => one.id === expressionId)?.source ?? "";
    return t("right", { words: inWords(document, { kind: "check", validationId: id }, source) });
  };
  return (
    <Section
      title={t("checks")}
      aside={
        entities.length > 0 &&
        validations.length < MOST.checks && (
          <Button icon={Plus} onClick={() => setAdding(true)}>
            {t("check")}
          </Button>
        )
      }
    >
      {validations.length === 0 ? (
        <p className={styles.quiet}>{t("checksText")}</p>
      ) : (
        <List label={t("checks")}>
          {validations.map((check) => {
            const { id, message } = check;
            const isOpen = open === id;
            return (
              <Row
                key={id}
                title={message.trim() === "" ? t("silent") : message}
                detail={detailOf(check)}
                mark={<Mark wrong={findings.some(({ to }) => to === at.check(id))} />}
                open={opener({ open: isOpen, onToggle: () => show(isOpen ? undefined : id) })}
              >
                {isOpen && <CheckEditor check={check} onGone={() => show(undefined)} />}
              </Row>
            );
          })}
        </List>
      )}
      <Dialog title={t("newCheck")} open={adding} onClose={() => setAdding(false)}>
        <NewCheck
          onDone={(message, entityId) => {
            let made = "";
            edit((document) => {
              const { document: next, checkId } = addCheck(document, { message, entityId });
              made = checkId;
              return next;
            });
            setAdding(false);
            show(made);
          }}
        />
      </Dialog>
    </Section>
  );
}

function NewCheck({ onDone }: { onDone: (message: string, entityId: string) => void }) {
  const { entities } = useBuilder().document;
  const [entityId, setEntityId] = useState(entities[0]?.id ?? "");
  return (
    <NewForm
      label={t("says")}
      needed={t("needed")}
      longest={2000}
      onDone={(message) => onDone(message, entityId)}
    >
      {entities.length > 1 && (
        <SelectField label={t("who")} value={entityId} onChange={(event) => setEntityId(event.target.value)}>
          {entities.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
    </NewForm>
  );
}

function Tables() {
  const { document, edit, findings, home } = useBuilder();
  const { referenceData } = document;
  const [adding, setAdding] = useState(false);
  const [, go] = useLocation();
  return (
    <Section
      title={t("tables")}
      aside={
        referenceData.length < MOST.tables && (
          <Button icon={Plus} onClick={() => setAdding(true)}>
            {t("table")}
          </Button>
        )
      }
    >
      {referenceData.length === 0 ? (
        <p className={styles.quiet}>{t("tablesText")}</p>
      ) : (
        <List label={t("tables")}>
          {referenceData.map(({ id, label, records }) => (
            <Row
              key={id}
              title={label}
              detail={t("rows", { count: records.length })}
              mark={<Mark wrong={findings.some(({ to }) => to === at.table(id))} />}
              open={linkTo(`${home}/${at.table(id)}`)}
            />
          ))}
        </List>
      )}
      <Dialog title={t("newTable")} open={adding} onClose={() => setAdding(false)}>
        <NewTable
          onDone={(name, use) => {
            let made = "";
            edit((document) => {
              const { document: next, tableId } = addTable(document, { name, use, row: t("firstRow") });
              made = tableId;
              return next;
            });
            go(`${home}/${at.table(made)}`);
          }}
        />
      </Dialog>
    </Section>
  );
}

function NewTable({ onDone }: { onDone: (name: string, use: TableUse) => void }) {
  const { entities } = useBuilder().document;
  const [use, setUse] = useState("list");
  // A kind of character has one table of characters that are ready.
  const without = entities.filter(({ presetsFrom }) => presetsFrom === undefined);
  const entity = without.find(({ id }) => `ready ${id}` === use);
  const wanted: TableUse = entity
    ? { kind: "ready", entityId: entity.id }
    : { kind: use === "lookup" ? "lookup" : "list" };
  return (
    <NewForm onDone={(name) => onDone(name, wanted)}>
      <SelectField label={t("use")} value={use} onChange={(event) => setUse(event.target.value)}>
        <option value="list">{t("list")}</option>
        <option value="lookup">{t("lookup")}</option>
        {without.map(({ id, label: name }) => (
          <option key={id} value={`ready ${id}`}>
            {entities.length > 1 ? t("readyOf", { name }) : t("ready")}
          </option>
        ))}
      </SelectField>
    </NewForm>
  );
}
