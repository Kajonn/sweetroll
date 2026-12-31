import type { Roll } from "@sweetroll/contracts";
import type { ReactNode } from "react";
import { RollResult, type ShownCard } from "../design/RollResult.tsx";
import { valueText } from "../fields/values.ts";
import { texts } from "../i18n/texts.ts";
import { audienceName } from "./audience.ts";
import { groupWords, type Names, shownDice, usedValues } from "./describe.ts";
import { outcomeText } from "./outcome.ts";
import styles from "./RollCard.module.css";

const t = texts("rollCard", {
  text: "Text",
  used: "Used",
  audience: "Who sees it",
  push: "Push",
  pushes: "{attempt} of {maxAttempts}",
  left: { one: "{count} card left in {deck}", other: "{count} cards left in {deck}" },
});

/** A saved roll, a push of one or cards from a deck, wherever a result shows. */
export function RollCard({
  roll,
  title,
  names = new Map(),
  actions,
  onClose,
}: {
  roll: Roll;
  title: string;
  names?: Names;
  actions?: ReactNode;
  onClose?: () => void;
}) {
  const { cards } = roll.breakdown;
  const used = usedValues(roll, names).join(" · ");
  return (
    <RollResult
      name={title}
      total={cards ? null : roll.total}
      outcome={outcomeText(roll)}
      dice={cards ? [] : shownDice(roll)}
      cards={cards ? shownCards(cards.drawn) : []}
      summary={cards ? t("left", { count: cards.remaining, deck: cards.deckLabel }) : used}
      actions={actions}
      details={<Details roll={roll} used={used} />}
      {...(onClose && { onClose })}
    />
  );
}

const shownCards = (drawn: NonNullable<Roll["breakdown"]["cards"]>["drawn"]): ShownCard[] =>
  drawn.map(({ id, label, values }) => ({
    id,
    name: label,
    text: Object.values(values)
      .map((value) => valueText({}, value))
      .join(" · "),
  }));

function Details({ roll, used }: { roll: Roll; used: string }) {
  const { output, audience, push } = roll;
  const facts = [
    { name: t("text"), value: output.trim() === String(roll.total) ? "" : output },
    ...groupWords(roll).map(({ name, dice, total }) => ({
      name,
      value: dice.length > 0 ? `${total} = ${dice.join(" · ")}` : String(total),
    })),
    { name: t("used"), value: used },
    { name: t("push"), value: push?.attempt ? t("pushes", push) : "" },
    { name: t("audience"), value: audienceName(audience) },
  ].filter(({ value }) => value !== "");
  return (
    <dl className={styles.facts}>
      {facts.map(({ name, value }, place) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: two groups of dice can have the same name.
        <div key={place}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
