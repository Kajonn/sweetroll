import { X } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../../../design/Button.tsx";
import { SelectField } from "../../../design/Field.tsx";
import { Group } from "../../../design/Frame.tsx";
import { texts } from "../../../i18n/texts.ts";
import { sourceOf, withRoll } from "../../document/actions.ts";
import { readRoll, type Term, writeRoll } from "../../document/roll-terms.ts";
import { rollInWords } from "../../document/roll-words.ts";
import type { ActionPlace, RollAction } from "../../document/types.ts";
import type { Use } from "../../document/uses.ts";
import { inWords, wordsFor } from "../../document/words.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { FormulaField, WordOptions } from "../formula-inputs.tsx";
import { AmountField, SettledField } from "../inputs.tsx";
import { DiceTermEditor } from "./DiceTermEditor.tsx";

const t = texts("rollFormula", {
  formula: "Formula of the roll",
  parts: "What is added up",
  add: "Add to the roll",
  choose: "Choose",
  dice: "Dice",
  moreDice: "More dice",
  number: "A number",
  amount: "Number",
  times: "Times",
  ifSo: "1 if {name}",
  when: "If {name}",
  piece: "Part of the formula",
  notFormula: "This is not a formula.",
  remove: "Remove {name}",
  theRoll: "The roll:",
  write: "Write the formula",
  pick: "Choose from lists",
});

/** What a roll is made of, as a list of things that are added up, or as its formula. */
export function RollFormula({ place, action }: { place: ActionPlace; action: RollAction }) {
  const { document, edit, findings } = useBuilder();
  const [writing, setWriting] = useState(false);
  const { expressionId } = action;
  const use: Use = { kind: "roll", ...place };
  const source = sourceOf(document, place);
  const terms = readRoll(source);
  if (writing || terms === undefined)
    return (
      <>
        <FormulaField
          label={t("formula")}
          expressionId={expressionId}
          use={use}
          write={(document, source) => withRoll(document, place, source)}
        />
        {terms && (
          <Group>
            <Button onClick={() => setWriting(false)}>{t("pick")}</Button>
          </Group>
        )}
      </>
    );
  const problem = findings.find((finding) => finding.expressionId === expressionId)?.message;
  return (
    <>
      <Terms
        label={t("parts")}
        add={t("add")}
        withDice
        terms={terms}
        use={use}
        onChange={(terms, about) =>
          edit(
            (document) => withRoll(document, place, writeRoll(terms)),
            about && `roll ${expressionId} ${about}`,
          )
        }
      />
      <div className={styles.says}>
        <p>
          {t("theRoll")} <strong>{rollInWords(document, use, source)}</strong>
        </p>
        <Button look="quiet" onClick={() => setWriting(true)}>
          {t("write")}
        </Button>
      </div>
      {problem && <p className={styles.wrong}>{problem}</p>}
    </>
  );
}

const DIE: Term = { kind: "dice", count: 1, die: { sides: 6 }, counted: { kind: "sum" } };

/** Things that are added up, each with its own settings, and a way to add another one. */
export function Terms({
  label,
  add,
  withDice = false,
  terms,
  use,
  onChange,
}: {
  label: string;
  add: string;
  withDice?: boolean;
  terms: readonly Term[];
  use: Use;
  /** `about` names what is typed, so that it is undone as a whole. */
  onChange: (terms: Term[], about?: string) => void;
}) {
  const { document } = useBuilder();
  const words = wordsFor(document, use).flatMap(({ type, source, label, ...word }) => {
    if (type === "number") return [{ ...word, source, label }];
    if (type === "text") return [];
    return [{ ...word, source: `if(${source}, 1, 0)`, label: t("ifSo", { name: label }) }];
  });
  const put = (index: number, term: Term, about?: string) =>
    onChange(
      terms.map((one, at) => (at === index ? term : one)),
      about && `${index} ${about}`,
    );
  const nameOf = (term: Term): string => {
    if (term.kind === "number" || term.kind === "dice") return t(term.kind);
    if (term.kind === "bonus") return t("when", { name: inWords(document, use, term.when) });
    return inWords(document, use, term.source);
  };
  const addTerm = (chosen: string) => {
    if (chosen === "dice") onChange([...terms, DIE]);
    else if (chosen === "number") onChange([...terms, { kind: "number", value: 1 }]);
    else onChange([...terms, ...(readRoll(chosen) ?? [])]);
  };
  return (
    <>
      <ul className={styles.terms} aria-label={label}>
        {terms.map((term, index) => {
          const name = nameOf(term);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: a part has no name of its own; its place is what it is known by.
            <li key={`${index} ${term.kind}`}>
              <OneTerm
                term={term}
                name={name}
                use={use}
                onChange={(next, about) => put(index, next, about)}
              />
              {terms.length > 1 && (
                <IconButton
                  icon={X}
                  label={t("remove", { name })}
                  onClick={() => onChange(terms.filter((_, at) => at !== index))}
                />
              )}
            </li>
          );
        })}
      </ul>
      <SelectField label={add} value="" onChange={(event) => addTerm(event.target.value)}>
        <option value="" disabled>
          {t("choose")}
        </option>
        <WordOptions words={words} />
        {withDice && <option value="dice">{t("moreDice")}</option>}
        <option value="number">{t("number")}</option>
      </SelectField>
    </>
  );
}

function OneTerm({
  term,
  name,
  use,
  onChange,
}: {
  term: Term;
  name: string;
  use: Use;
  onChange: (term: Term, about?: string) => void;
}) {
  switch (term.kind) {
    case "dice":
      return <DiceTermEditor term={term} use={use} onChange={onChange} />;
    case "number":
      return (
        <AmountField
          label={t("amount")}
          value={term.value}
          onChange={(value) => onChange({ ...term, value }, "number")}
        />
      );
    case "value": {
      const { less, ...rest } = term;
      return (
        <div className={styles.value}>
          <span>{name}</span>
          <AmountField
            label={t("times")}
            value={less ? -term.times : term.times}
            onChange={(times) =>
              onChange({ ...rest, times: Math.abs(times), ...(times < 0 && { less: true }) }, "times")
            }
          />
        </div>
      );
    }
    case "bonus": {
      const { less, ...rest } = term;
      return (
        <div className={styles.value}>
          <span>{name}</span>
          <AmountField
            label={t("amount")}
            value={less ? -term.amount : term.amount}
            onChange={(amount) => onChange({ ...rest, amount }, "amount")}
          />
        </div>
      );
    }
    default:
      return (
        <SettledField
          label={t("piece")}
          hint={name}
          value={term.source}
          check={(text) => (readRoll(text) === undefined ? t("notFormula") : undefined)}
          onChange={(source) => onChange({ ...term, source })}
        />
      );
  }
}
