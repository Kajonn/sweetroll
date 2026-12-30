import { ChevronDown, Dices, type LucideIcon, Settings2, X } from "lucide-react";
import type { ReactNode } from "react";
import { formatNumber, texts } from "../i18n/texts.ts";
import { IconButton } from "./Button.tsx";
import { classes } from "./classes.ts";
import styles from "./Roll.module.css";
import { Unseen } from "./Unseen.tsx";

const t = texts("roll", {
  options: "Options for {name}",
  close: "Close the result",
  how: "How it was counted",
  dropped: "{face}, not counted",
  result: "Result of {name}",
});

/** Rolls at once. `onOptions` opens what can be chosen before the roll. */
export function RollButton({
  name,
  hint,
  icon: Icon = Dices,
  busy = false,
  disabled = false,
  onRoll,
  onOptions,
}: {
  name: string;
  hint?: ReactNode;
  icon?: LucideIcon;
  busy?: boolean;
  disabled?: boolean;
  onRoll: () => void;
  onOptions?: (() => void) | undefined;
}) {
  return (
    <div className={styles.split}>
      <button
        type="button"
        className={styles.roll}
        disabled={disabled}
        aria-busy={busy || undefined}
        onClick={busy ? undefined : onRoll}
      >
        <Icon size={22} aria-hidden />
        <span>
          {name}
          {hint && <small>{hint}</small>}
        </span>
      </button>
      {onOptions && (
        <IconButton icon={Settings2} label={t("options", { name })} disabled={disabled} onClick={onOptions} />
      )}
    </div>
  );
}

export type ShownDie = {
  /** What is on the face: a number, or the words of a die of the system's own. */
  face: string;
  /** The die was rolled, but the rule leaves it out. */
  dropped?: boolean;
};

export type ShownCard = { readonly id: string; readonly name: string; readonly text?: string };

/** The one place where a result shows, with what can be done with it. */
export function RollResult({
  name,
  total,
  outcome,
  dice = [],
  cards = [],
  summary,
  actions,
  details,
  onClose,
}: {
  name: string;
  /** Null for a result that is no number, such as a card. */
  total: number | null;
  /** The named result, such as "Success". */
  outcome?: string | undefined;
  dice?: readonly ShownDie[];
  cards?: readonly ShownCard[];
  /** What was added to the dice. */
  summary?: ReactNode;
  actions?: ReactNode;
  details?: ReactNode;
  onClose?: () => void;
}) {
  return (
    <section className={styles.result} aria-label={t("result", { name })}>
      <div className={styles.head}>
        {total !== null && <strong className={styles.total}>{formatNumber(total)}</strong>}
        <div className={styles.words}>
          <span className={styles.name}>{name}</span>
          {outcome && <span className={styles.outcome}>{outcome}</span>}
        </div>
        {onClose && <IconButton icon={X} label={t("close")} onClick={onClose} />}
      </div>
      {cards.length > 0 && (
        <ul className={styles.cards}>
          {cards.map(({ id, name, text }) => (
            <li key={id}>
              <b>{name}</b>
              {text && <small>{text}</small>}
            </li>
          ))}
        </ul>
      )}
      {(dice.length > 0 || summary || actions) && (
        <div className={styles.row}>
          {(dice.length > 0 || summary) && (
            <ul className={styles.dice}>
              {dice.map((die, place) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: dice have no other name than their place.
                <li key={place} className={classes(styles.die, die.dropped === true && styles.dropped)}>
                  {die.dropped ? (
                    <>
                      <span aria-hidden>{die.face}</span>
                      <Unseen>{t("dropped", { face: die.face })}</Unseen>
                    </>
                  ) : (
                    die.face
                  )}
                </li>
              ))}
              {summary && <li className={styles.summary}>{summary}</li>}
            </ul>
          )}
          {actions && <div className={styles.actions}>{actions}</div>}
        </div>
      )}
      {details && (
        <details className={styles.details}>
          <summary>
            {t("how")}
            <ChevronDown size={16} aria-hidden />
          </summary>
          {details}
        </details>
      )}
    </section>
  );
}
