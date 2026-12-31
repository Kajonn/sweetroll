import { Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "../../../design/Button.tsx";
import { SelectField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { Row } from "../../../design/List.tsx";
import { SortableList } from "../../../design/Sortable.tsx";
import { texts } from "../../../i18n/texts.ts";
import { addBand, type Bands as Kind, nextOutcome, removeBand } from "../../document/actions.ts";
import { changed, moved, withAction, withSource } from "../../document/edit.ts";
import { type Condition, readCondition, writeCondition } from "../../document/roll-terms.ts";
import { conditionInWords } from "../../document/roll-words.ts";
import type { ActionPlace, RollAction } from "../../document/types.ts";
import type { Use } from "../../document/uses.ts";
import { inWords } from "../../document/words.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { AmountOrWord, FormulaField } from "../formula-inputs.tsx";
import { NameField } from "../inputs.tsx";
import { PartOf } from "./PartOf.tsx";

const t = texts("rollBands", {
  outcomes: "Outcomes",
  outcomesHint: "The first one that applies names the result. Without outcomes, the total is the result.",
  outcome: "Outcome",
  newOutcome: "Outcome {number}",
  details: "Numbers beside the result",
  detailsHint: "Such as how far the total is above a number.",
  detail: "Number",
  newDetail: "Number {number}",
  applies: "Applies when the total is",
  atLeast: "At least",
  atMost: "At most",
  exactly: "Exactly",
  otherwise: "Anything else",
  formula: "A formula decides",
  compared: "Compared with",
  number: "Total",
  when: "Formula that decides",
  value: "Formula of the number",
  remove: "Delete",
});

const MOST = { outcomes: 16, details: 8 } as const;
const CONDITIONS = ["atLeast", "atMost", "exactly", "otherwise", "formula"] as const;

/** What a roll comes to, by names or by numbers, in the order in which they are looked at. */
export function Bands({ list, place, action }: { list: Kind; place: ActionPlace; action: RollAction }) {
  const { document, edit, findings } = useBuilder();
  const [open, setOpen] = useState<string>();
  const bands = action[list] ?? [];
  const isOutcomes = list === "outcomes";
  const add = () => {
    let made = "";
    edit((document) => {
      const number = bands.length + 1;
      const wanted = isOutcomes
        ? { name: t("newOutcome", { number }), source: nextOutcome(bands.length) }
        : { name: t("newDetail", { number }), source: "roll.total" };
      const next = addBand(document, place, list, wanted);
      made = next.bandId;
      return next.document;
    });
    setOpen(made);
  };
  const sourceOf = (id: string) => document.expressions.find((one) => one.id === id)?.source ?? "";
  return (
    <PartOf
      title={t(list)}
      hint={t(isOutcomes ? "outcomesHint" : "detailsHint")}
      add={t(isOutcomes ? "outcome" : "detail")}
      onAdd={bands.length < MOST[list] && add}
    >
      {bands.length > 0 && (
        <SortableList
          label={t(list)}
          items={bands}
          name={({ label }) => label}
          onMove={(from, to) =>
            edit((document) =>
              withAction(document, place, (action) =>
                action.kind === "roll" ? { ...action, [list]: moved(action[list] ?? [], from, to) } : action,
              ),
            )
          }
        >
          {({ id, label, expressionId }, handle) => {
            const use: Use = { kind: list, bandId: id, ...place };
            const isOpen = open === id;
            const problem = findings.find((finding) => finding.expressionId === expressionId)?.message;
            const source = sourceOf(expressionId);
            return (
              <EditedRow
                key={id}
                title={label}
                detail={
                  problem ??
                  (isOutcomes ? conditionInWords(document, use, source) : inWords(document, use, source))
                }
                handle={handle}
                isOpen={isOpen}
                onOpen={(open) => setOpen(open ? id : undefined)}
              >
                <NameField
                  data-first
                  value={label}
                  onChange={(label) =>
                    edit(
                      (document) =>
                        withAction(document, place, (action) =>
                          action.kind === "roll"
                            ? {
                                ...action,
                                [list]: changed(action[list] ?? [], id, (band) => ({ ...band, label })),
                              }
                            : action,
                        ),
                      `${expressionId} label`,
                    )
                  }
                />
                {isOutcomes ? (
                  <ConditionEditor expressionId={expressionId} source={source} use={use} />
                ) : (
                  <FormulaField label={t("value")} expressionId={expressionId} use={use} />
                )}
                <Group>
                  <Button
                    icon={Trash2}
                    onClick={() => {
                      edit((document) => removeBand(document, place, list, id));
                      setOpen(undefined);
                    }}
                  >
                    {t("remove")}
                  </Button>
                </Group>
              </EditedRow>
            );
          }}
        </SortableList>
      )}
    </PartOf>
  );
}

/** A row that opens to be edited in its place. */
export function EditedRow({
  isOpen,
  onOpen,
  children,
  ...row
}: {
  title: string;
  detail: ReactNode;
  handle?: ReactNode;
  mark?: ReactNode;
  isOpen: boolean;
  onOpen: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Row
      {...row}
      open={(content, className) => (
        <button type="button" className={className} aria-expanded={isOpen} onClick={() => onOpen(!isOpen)}>
          {content}
        </button>
      )}
    >
      {isOpen && <div className={styles.editor}>{children}</div>}
    </Row>
  );
}

function ConditionEditor({ expressionId, source, use }: { expressionId: string; source: string; use: Use }) {
  const { edit } = useBuilder();
  // What someone writes may read as "at least 5" halfway; the formula stays until they choose otherwise.
  const [writing, setWriting] = useState(false);
  const read = readCondition(source);
  const condition: Condition = writing ? { kind: "formula", source } : read;
  const set = (next: Condition, about?: string) =>
    edit(
      (document) => withSource(document, expressionId, writeCondition(next)),
      about && `source ${expressionId}`,
    );
  const choose = (kind: Condition["kind"]) => {
    setWriting(kind === "formula");
    if (kind === "formula") return;
    if (kind === "otherwise") return set({ kind });
    set({ kind, amount: "amount" in read ? read.amount : 10 });
  };
  return (
    <>
      <SelectField
        label={t("applies")}
        value={condition.kind}
        onChange={(event) => choose(event.target.value as Condition["kind"])}
      >
        {CONDITIONS.map((kind) => (
          <option key={kind} value={kind}>
            {t(kind)}
          </option>
        ))}
      </SelectField>
      {condition.kind === "formula" && (
        <FormulaField label={t("when")} expressionId={expressionId} use={use} />
      )}
      {"amount" in condition && (
        <AmountOrWord
          label={t("compared")}
          amount={t("number")}
          value={condition.amount}
          use={use}
          first={10}
          onChange={(amount) => set({ ...condition, amount }, "amount")}
        />
      )}
    </>
  );
}
