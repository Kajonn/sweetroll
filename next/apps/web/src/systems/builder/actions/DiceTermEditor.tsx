import { SelectField } from "../../../design/Field.tsx";
import { More } from "../../../design/More.tsx";
import { texts } from "../../../i18n/texts.ts";
import { symbolsOf } from "../../document/actions.ts";
import { idFor, idsOf } from "../../document/ids.ts";
import {
  type Amount,
  type Counted,
  type DiceTerm,
  groupsOf,
  readRoll,
  writeRoll,
} from "../../document/roll-terms.ts";
import type { Use } from "../../document/uses.ts";
import { inWords, wordsFor } from "../../document/words.ts";
import { useBuilder } from "../BuilderContext.ts";
import styles from "../builder.module.css";
import { AmountOrWord } from "../formula-inputs.tsx";
import { AmountField, SettledField } from "../inputs.tsx";
import { Terms } from "./RollFormula.tsx";

const t = texts("diceTerm", {
  count: "How many",
  countParts: "How many dice",
  addToCount: "One more die for each point of",
  die: "Die",
  standard: "Dice with numbers",
  own: "Dice of this system",
  other: "Other",
  sidesOf: "As many sides as",
  sides: "Sides",
  counts: "What counts",
  sum: "All, added up",
  keepHighest: "Only the highest",
  keepLowest: "Only the lowest",
  countAtLeast: "How many show at least",
  countAtMost: "How many show at most",
  countEqual: "How many show exactly",
  countSymbol: "How many {symbol}",
  kept: "How many are kept",
  compared: "Compared with",
  number: "Number",
  more: "More about these dice",
  explode: "Roll again and add",
  reroll: "Roll once more instead",
  never: "Never",
  onHighest: "On the highest side",
  onSide: "On one side",
  side: "Side",
  name: "Name of these dice",
  nameHint: "Shown with the result. Outcomes and pushes know the dice by it.",
});

const SIDES = [4, 6, 8, 10, 12, 20, 100];
const COUNTS = ["keepHighest", "keepLowest", "countAtLeast", "countAtMost", "countEqual"] as const;

/** Which dice are thrown, how many of them, and what of them counts. */
export function DiceTermEditor({
  term,
  use,
  onChange,
}: {
  term: DiceTerm;
  use: Use;
  onChange: (term: DiceTerm, about?: string) => void;
}) {
  const { document } = useBuilder();
  const { count, die, counted, explode, reroll, group } = term;
  const own = document.dice ?? [];
  const ownDie = "dieId" in die ? own.find(({ id }) => id === die.dieId) : undefined;
  const symbols = ownDie ? symbolsOf(ownDie) : [];
  const sides = "sides" in die ? die.sides : undefined;
  const isOther = typeof sides === "number" && !SIDES.includes(sides);
  const numbers = wordsFor(document, use).filter(({ type }) => type === "number");
  const isKnown = typeof sides !== "string" || numbers.some(({ source }) => source === sides);
  const set = (change: Partial<DiceTerm>, about?: string) => onChange({ ...term, ...change }, about);
  const without = (key: "explode" | "reroll" | "group") => {
    const { [key]: _, ...rest } = term;
    onChange(rest);
  };

  const chooseDie = (chosen: string) => {
    if (chosen === "other") return set({ die: { sides: 3 } });
    if (chosen.startsWith("own ")) return set({ die: { dieId: chosen.slice(4) } });
    set({ die: { sides: /^\d+$/.test(chosen) ? Number(chosen) : chosen } });
  };
  const chooseCounted = (chosen: string) => {
    if (chosen === "sum") return set({ counted: { kind: "sum" } });
    if (chosen.startsWith("symbol "))
      return set({ counted: { kind: "countSymbol", symbol: chosen.slice(7) } });
    const kind = chosen as (typeof COUNTS)[number];
    const isKept = kind === "keepHighest" || kind === "keepLowest";
    const amount: Amount = isKept ? 1 : typeof sides === "number" ? sides : 1;
    // Keeping one of a single die changes nothing, so there is a second one.
    set({ counted: { kind, amount }, ...(isKept && count === 1 && { count: 2 }) });
  };
  const setCount = (terms: Parameters<typeof writeRoll>[0], about?: string) => {
    const [only] = terms;
    const next = terms.length === 1 && only?.kind === "number" ? Math.max(1, only.value) : writeRoll(terms);
    set({ count: terms.length === 0 ? 1 : next }, about && `count ${about}`);
  };

  return (
    <div className={styles.dice}>
      {typeof count === "string" && (
        <Terms
          label={t("countParts")}
          add={t("addToCount")}
          terms={readRoll(count) ?? []}
          use={use}
          onChange={setCount}
        />
      )}
      <div className={styles.beside}>
        {typeof count === "number" && (
          <AmountField
            label={t("count")}
            whole
            min={1}
            max={100}
            value={count}
            onChange={(count) => set({ count }, "count")}
          />
        )}
        <SelectField
          label={t("die")}
          value={"dieId" in die ? `own ${die.dieId}` : isOther ? "other" : String(die.sides)}
          onChange={(event) => chooseDie(event.target.value)}
        >
          <optgroup label={t("standard")}>
            {SIDES.map((sides) => (
              <option key={sides} value={sides}>
                d{sides}
              </option>
            ))}
            <option value="other">{t("other")}</option>
            {!isKnown && <option value={sides}>{inWords(document, use, sides)}</option>}
          </optgroup>
          {own.length > 0 && (
            <optgroup label={t("own")}>
              {own.map(({ id, label }) => (
                <option key={id} value={`own ${id}`}>
                  {label}
                </option>
              ))}
            </optgroup>
          )}
          {numbers.length > 0 && (
            <optgroup label={t("sidesOf")}>
              {numbers.map(({ source, label }) => (
                <option key={source} value={source}>
                  {label}
                </option>
              ))}
            </optgroup>
          )}
        </SelectField>
        {isOther && (
          <AmountField
            label={t("sides")}
            whole
            min={1}
            max={1000}
            value={sides}
            onChange={(sides) => set({ die: { sides } }, "sides")}
          />
        )}
      </div>
      <div className={styles.beside}>
        <SelectField
          label={t("counts")}
          value={counted.kind === "countSymbol" ? `symbol ${counted.symbol}` : counted.kind}
          onChange={(event) => chooseCounted(event.target.value)}
        >
          <option value="sum">{t("sum")}</option>
          {COUNTS.map((kind) => (
            <option key={kind} value={kind}>
              {t(kind)}
            </option>
          ))}
          {[...new Set([...symbols, ...(counted.kind === "countSymbol" ? [counted.symbol] : [])])].map(
            (symbol) => (
              <option key={symbol} value={`symbol ${symbol}`}>
                {t("countSymbol", { symbol })}
              </option>
            ),
          )}
        </SelectField>
        {"amount" in counted && (
          <CountedAmount counted={counted} use={use} onChange={(counted, about) => set({ counted }, about)} />
        )}
      </div>
      <More label={t("more")} open={explode !== undefined || reroll !== undefined}>
        <Again
          label={t("explode")}
          highest
          value={explode}
          onChange={(explode, about) =>
            explode === undefined ? without("explode") : set({ explode }, about)
          }
        />
        <Again
          label={t("reroll")}
          value={reroll}
          onChange={(reroll, about) =>
            reroll === undefined || reroll === "highest" ? without("reroll") : set({ reroll }, about)
          }
        />
        <SettledField
          label={t("name")}
          hint={t("nameHint")}
          maxLength={120}
          value={group?.label ?? ""}
          onChange={(text) => {
            const label = text.trim();
            if (label === "") return without("group");
            const taken = idsOf(groupsOf(sourceIn(document, use)));
            set({ group: { id: group?.id ?? idFor(label, taken, "dice"), label } });
          }}
        />
        {typeof count === "number" && (
          <Terms
            label={t("countParts")}
            add={t("addToCount")}
            terms={[]}
            use={use}
            onChange={(added) => setCount(count === 1 ? added : [{ kind: "number", value: count }, ...added])}
          />
        )}
      </More>
    </div>
  );
}

/** The formula that a part belongs to. */
const sourceIn = (document: ReturnType<typeof useBuilder>["document"], use: Use): string => {
  if (!("actionId" in use)) return "";
  const { templateId, actionId } = use;
  const actions =
    templateId === undefined
      ? document.actions
      : (document.templates.find(({ id }) => id === templateId)?.grantedActions ?? []);
  const action = actions.find(({ id }) => id === actionId);
  const id = action?.kind === "roll" ? action.expressionId : undefined;
  return document.expressions.find((expression) => expression.id === id)?.source ?? "";
};

function CountedAmount({
  counted,
  use,
  onChange,
}: {
  counted: Extract<Counted, { amount: Amount }>;
  use: Use;
  onChange: (counted: Counted, about: string) => void;
}) {
  const { kind, amount } = counted;
  const isKept = kind === "keepHighest" || kind === "keepLowest";
  if (isKept && typeof amount === "number")
    return (
      <AmountField
        label={t("kept")}
        whole
        min={1}
        value={amount}
        onChange={(amount) => onChange({ kind, amount }, "amount")}
      />
    );
  return (
    <AmountOrWord
      label={t(isKept ? "kept" : "compared")}
      amount={t("number")}
      value={amount}
      use={use}
      onChange={(amount) => onChange({ kind, amount }, "amount")}
    />
  );
}

/** On which side dice are thrown another time. */
function Again({
  label,
  highest = false,
  value,
  onChange,
}: {
  label: string;
  highest?: boolean;
  value: Amount | undefined;
  onChange: (value: Amount | "highest" | undefined, about?: string) => void;
}) {
  const kind = value === undefined ? "never" : value === "highest" ? "highest" : "side";
  return (
    <div className={styles.beside}>
      <SelectField
        label={label}
        value={kind}
        onChange={(event) => {
          const chosen = event.target.value;
          onChange(chosen === "never" ? undefined : chosen === "highest" ? "highest" : 1);
        }}
      >
        <option value="never">{t("never")}</option>
        {highest && <option value="highest">{t("onHighest")}</option>}
        <option value="side">{t("onSide")}</option>
      </SelectField>
      {kind === "side" &&
        (typeof value === "number" ? (
          <AmountField label={t("side")} value={value} onChange={(side) => onChange(side, label)} />
        ) : (
          <SettledField label={t("side")} value={String(value)} onChange={(side) => onChange(side)} />
        ))}
    </div>
  );
}
